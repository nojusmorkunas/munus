package handlers

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/go-chi/chi/v5"
	appdb "github.com/nojusmorkunas/munus/db"
	"github.com/nojusmorkunas/munus/models"
)

func testGroupsServer(t *testing.T) (*sql.DB, http.Handler) {
	t.Helper()
	db, err := appdb.Init(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })

	auth := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			id, _ := strconv.ParseInt(req.Header.Get("X-Test-User"), 10, 64)
			user, err := appdb.GetUserByID(db, id)
			if err != nil {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			next.ServeHTTP(w, req.WithContext(context.WithValue(req.Context(), userContextKey, user)))
		})
	}
	adminOnly := func(next http.Handler) http.Handler {
		return auth(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			u := UserFromContext(req.Context())
			if u == nil || !u.IsAdmin {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			next.ServeHTTP(w, req)
		}))
	}

	r := chi.NewRouter()
	r.Get("/api/public/{token}", GetPublicList(db))
	r.Post("/api/auth/signup/{token}", Signup(db))
	r.Group(func(r chi.Router) {
		r.Use(auth)
		r.Get("/api/groups", GetMyGroups(db))
		r.Put("/api/profile/visibility", UpdateMyVisibility(db))
		r.Get("/api/users", GetUsers(db))
		r.Get("/api/users/{id}", GetUser(db))
		r.Get("/api/items/mine", GetMyItems(db))
		r.Get("/api/items/user/{userId}", GetUserItems(db))
		r.Post("/api/items", CreateItem(db))
		r.Put("/api/items/{id}", UpdateItem(db))
		r.Delete("/api/items/{id}", DeleteItem(db))
		r.Post("/api/items/{id}/claim", ClaimItem(db))
		r.Post("/api/users/{id}/suggestions", CreateSuggestion(db))
	})
	r.Group(func(r chi.Router) {
		r.Use(adminOnly)
		r.Get("/api/admin/users", AdminListUsers(db))
		r.Post("/api/admin/users", AdminCreateUser(db))
		r.Put("/api/admin/users/{id}/groups", AdminSetUserGroups(db))
		r.Get("/api/admin/groups", AdminListGroups(db))
		r.Post("/api/admin/groups", AdminCreateGroup(db))
		r.Put("/api/admin/groups/{id}", AdminRenameGroup(db))
		r.Delete("/api/admin/groups/{id}", AdminDeleteGroup(db))
		r.Post("/api/admin/signup-links", AdminCreateSignupLink(db))
	})
	return db, r
}

func createAdmin(t *testing.T, db *sql.DB, name string) *models.User {
	t.Helper()
	u, err := appdb.CreateUser(db, name, "password", name, "", true)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func userIDSet(users []models.User) map[int64]bool {
	out := make(map[int64]bool, len(users))
	for _, u := range users {
		out[u.ID] = true
	}
	return out
}

func TestDefaultSingleGroupAndUpgradeMigration(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "upgrade.db")
	db, err := appdb.Init(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := appdb.SeedAdmin(db, "admin", "secret", "Admin"); err != nil {
		t.Fatal(err)
	}
	alice := createUser(t, db, "alice")
	bob := createUser(t, db, "bob")

	// Simulate an older DB that had users before groups existed, then re-run Init.
	if _, err := db.Exec("DELETE FROM group_members; DELETE FROM groups"); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db, err = appdb.Init(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	groups, err := appdb.GetAllGroups(db)
	if err != nil || len(groups) != 1 || groups[0].MemberCount != 3 {
		t.Fatalf("upgraded default group = %+v, err=%v", groups, err)
	}
	if ok, err := appdb.CanViewUser(db, alice.ID, bob.ID); err != nil || !ok {
		t.Fatalf("expected users in default group to see each other: ok=%v err=%v", ok, err)
	}
}

func TestGroupIsolationClaimMaskingAndVisibility(t *testing.T) {
	db, h := testGroupsServer(t)
	admin := createAdmin(t, db, "admin")
	alice := createUser(t, db, "alice")
	bob := createUser(t, db, "bob")
	charlie := createUser(t, db, "charlie")

	// Default group becomes Family; create Coworkers with charlie and admin (host).
	groups := decode[[]models.Group](t, call(t, h, admin, "GET", "/api/admin/groups", nil))
	if len(groups) != 1 {
		t.Fatalf("expected 1 default group, got %+v", groups)
	}
	familyID := groups[0].ID

	rec := call(t, h, admin, "PUT", fmt.Sprintf("/api/admin/groups/%d", familyID), map[string]any{"name": "Family"})
	expectStatus(t, rec, http.StatusOK, "rename default group")

	rec = call(t, h, admin, "POST", "/api/admin/groups", map[string]any{
		"name":      "Coworkers",
		"memberIds": []int64{admin.ID, charlie.ID},
	})
	expectStatus(t, rec, http.StatusCreated, "create coworkers")
	coworkers := decode[models.Group](t, rec)

	// Move charlie out of Family so Family={admin,alice,bob} and Coworkers={admin,charlie}.
	expectStatus(t, call(t, h, admin, "PUT", fmt.Sprintf("/api/admin/users/%d/groups", charlie.ID), map[string]any{
		"groupIds": []int64{coworkers.ID},
	}), http.StatusNoContent, "set charlie groups")

	// Items on charlie's and admin's lists.
	charlieItem := decode[models.ItemView](t, call(t, h, charlie, "POST", "/api/items", map[string]any{"name": "Keyboard"}))
	hostItem := decode[models.ItemView](t, call(t, h, admin, "POST", "/api/items", map[string]any{"name": "Coffee grinder"}))

	// Alice (Family) sees Family members only, never charlie.
	aliceUsers := userIDSet(decode[[]models.User](t, call(t, h, alice, "GET", "/api/users", nil)))
	if !aliceUsers[bob.ID] || !aliceUsers[admin.ID] || aliceUsers[charlie.ID] {
		t.Fatalf("alice visible users = %+v", aliceUsers)
	}
	expectStatus(t, call(t, h, alice, "GET", fmt.Sprintf("/api/users/%d", charlie.ID), nil), http.StatusNotFound, "alice get charlie")
	expectStatus(t, call(t, h, alice, "GET", fmt.Sprintf("/api/items/user/%d", charlie.ID), nil), http.StatusNotFound, "alice get charlie items")
	expectStatus(t, call(t, h, alice, "POST", fmt.Sprintf("/api/items/%d/claim", charlieItem.ID), nil), http.StatusNotFound, "alice claim charlie item")
	expectStatus(t, call(t, h, alice, "POST", fmt.Sprintf("/api/users/%d/suggestions", charlie.ID), map[string]any{"name": "Mug"}), http.StatusNotFound, "alice suggest to charlie")

	// Admin still sees every user in /api/admin/users even after leaving Coworkers.
	expectStatus(t, call(t, h, admin, "PUT", fmt.Sprintf("/api/admin/users/%d/groups", admin.ID), map[string]any{
		"groupIds": []int64{familyID},
	}), http.StatusNoContent, "admin leaves coworkers")
	adminBrowse := userIDSet(decode[[]models.User](t, call(t, h, admin, "GET", "/api/users", nil)))
	if adminBrowse[charlie.ID] {
		t.Fatal("admin should not see charlie on browse when not sharing a group")
	}
	adminAll := userIDSet(decode[[]models.User](t, call(t, h, admin, "GET", "/api/admin/users", nil)))
	if !adminAll[charlie.ID] || !adminAll[alice.ID] {
		t.Fatalf("admin directory missing users: %+v", adminAll)
	}

	// Put admin back in both groups so we can test cross-circle claim masking and visibility subsets.
	expectStatus(t, call(t, h, admin, "PUT", fmt.Sprintf("/api/admin/users/%d/groups", admin.ID), map[string]any{
		"groupIds": []int64{familyID, coworkers.ID},
	}), http.StatusNoContent, "admin rejoins coworkers")

	// Alice (Family) claims admin's item.
	expectStatus(t, call(t, h, alice, "POST", fmt.Sprintf("/api/items/%d/claim", hostItem.ID), nil), http.StatusNoContent, "alice claims host item")

	// Bob (Family) sees Alice's name; Charlie (Coworkers) sees claimed=true without Alice's name.
	bobView := findItem(decode[[]models.ItemView](t, call(t, h, bob, "GET", fmt.Sprintf("/api/items/user/%d", admin.ID), nil)), hostItem.ID)
	if bobView == nil || !bobView.Claimed || bobView.ClaimedByName != "alice" {
		t.Fatalf("bob should see claimer name in same group: %+v", bobView)
	}
	charlieView := findItem(decode[[]models.ItemView](t, call(t, h, charlie, "GET", fmt.Sprintf("/api/items/user/%d", admin.ID), nil)), hostItem.ID)
	if charlieView == nil || !charlieView.Claimed || charlieView.ClaimedByName != "" {
		t.Fatalf("charlie should see claimed without cross-circle name: %+v", charlieView)
	}

	// Admin restricts their own list to Family only.
	rec = call(t, h, admin, "PUT", "/api/profile/visibility", map[string]any{
		"listVisibility":  "selected",
		"visibleGroupIds": []int64{familyID},
	})
	expectStatus(t, rec, http.StatusOK, "restrict visibility to family")

	// Charlie can no longer see admin's list, while Alice still can, and admin can still see Charlie's list.
	charlieUsers := userIDSet(decode[[]models.User](t, call(t, h, charlie, "GET", "/api/users", nil)))
	if charlieUsers[admin.ID] {
		t.Fatal("charlie should not see admin after admin restricted list to family")
	}
	expectStatus(t, call(t, h, charlie, "GET", fmt.Sprintf("/api/items/user/%d", admin.ID), nil), http.StatusNotFound, "charlie blocked from restricted list")
	expectStatus(t, call(t, h, alice, "GET", fmt.Sprintf("/api/items/user/%d", admin.ID), nil), http.StatusOK, "alice still sees family list")
	expectStatus(t, call(t, h, admin, "GET", fmt.Sprintf("/api/items/user/%d", charlie.ID), nil), http.StatusOK, "admin still sees coworker list")

	// Public share link still works even if list is hidden from all groups.
	expectStatus(t, call(t, h, admin, "PUT", "/api/profile/visibility", map[string]any{
		"listVisibility":  "selected",
		"visibleGroupIds": []int64{},
	}), http.StatusOK, "hide from all groups")
	expectStatus(t, call(t, h, alice, "GET", fmt.Sprintf("/api/items/user/%d", admin.ID), nil), http.StatusNotFound, "alice blocked when hidden")
	adminFull, _ := appdb.GetUserByID(db, admin.ID)
	expectStatus(t, call(t, h, nil, "GET", "/api/public/"+adminFull.PublicToken, nil), http.StatusOK, "public share link still works")
}

func TestInviteLinkGroupAssignmentAndLastGroupGuard(t *testing.T) {
	db, h := testGroupsServer(t)
	admin := createAdmin(t, db, "admin")

	groups := decode[[]models.Group](t, call(t, h, admin, "GET", "/api/admin/groups", nil))
	defaultID := groups[0].ID

	// Cannot delete the only group.
	expectStatus(t, call(t, h, admin, "DELETE", fmt.Sprintf("/api/admin/groups/%d", defaultID), nil), http.StatusBadRequest, "delete only group")

	// Create an invite link while only one group exists.
	singleGroupToken := decode[map[string]string](t, call(t, h, admin, "POST", "/api/admin/signup-links", nil))["token"]

	// Now create a second group and an invite link targeting only the second group.
	friends := decode[models.Group](t, call(t, h, admin, "POST", "/api/admin/groups", map[string]any{"name": "Friends"}))
	friendsToken := decode[map[string]string](t, call(t, h, admin, "POST", "/api/admin/signup-links", map[string]any{
		"groupIds": []int64{friends.ID},
	}))["token"]

	// Duplicate group name is rejected.
	expectStatus(t, call(t, h, admin, "POST", "/api/admin/groups", map[string]any{"name": "Friends"}), http.StatusConflict, "duplicate group")

	// Sign up with the earlier single-group link: lands in the original default group.
	rec := call(t, h, nil, "POST", "/api/auth/signup/"+singleGroupToken, map[string]any{
		"username": "dana", "displayName": "Dana", "password": "password",
	})
	expectStatus(t, rec, http.StatusCreated, "signup single-group token")
	dana := decode[struct {
		User models.User `json:"user"`
	}](t, rec).User
	if len(dana.GroupIDs) != 1 || dana.GroupIDs[0] != defaultID {
		t.Fatalf("dana groups = %+v, want [%d]", dana.GroupIDs, defaultID)
	}

	// Sign up with the Friends link: lands only in Friends.
	rec = call(t, h, nil, "POST", "/api/auth/signup/"+friendsToken, map[string]any{
		"username": "eli", "displayName": "Eli", "password": "password",
	})
	expectStatus(t, rec, http.StatusCreated, "signup friends token")
	eli := decode[struct {
		User models.User `json:"user"`
	}](t, rec).User
	if len(eli.GroupIDs) != 1 || eli.GroupIDs[0] != friends.ID {
		t.Fatalf("eli groups = %+v, want [%d]", eli.GroupIDs, friends.ID)
	}

	// Dana and Eli cannot see each other.
	expectStatus(t, call(t, h, &dana, "GET", fmt.Sprintf("/api/users/%d", eli.ID), nil), http.StatusNotFound, "dana cannot see eli")

	// Deleting Friends succeeds now that two groups exist, and leaves Eli ungrouped (not leaked into default group).
	expectStatus(t, call(t, h, admin, "DELETE", fmt.Sprintf("/api/admin/groups/%d", friends.ID), nil), http.StatusNoContent, "delete friends group")
	expectStatus(t, call(t, h, &dana, "GET", fmt.Sprintf("/api/users/%d", eli.ID), nil), http.StatusNotFound, "eli still isolated after group delete")
}
