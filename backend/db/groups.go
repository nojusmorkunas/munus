package db

import (
	"database/sql"

	"github.com/nojusmorkunas/munus/models"
)

func GetAllGroups(db *sql.DB) ([]models.Group, error) {
	rows, err := db.Query(`
		SELECT g.id, g.name, COUNT(gm.user_id)
		FROM groups g
		LEFT JOIN group_members gm ON gm.group_id = g.id
		GROUP BY g.id, g.name
		ORDER BY g.id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	groups := []models.Group{}
	for rows.Next() {
		var g models.Group
		if err := rows.Scan(&g.ID, &g.Name, &g.MemberCount); err != nil {
			return nil, err
		}
		groups = append(groups, g)
	}
	return groups, rows.Err()
}

func GetGroupsForUser(db *sql.DB, userID int64) ([]models.Group, error) {
	rows, err := db.Query(`
		SELECT g.id, g.name
		FROM groups g
		JOIN group_members gm ON gm.group_id = g.id
		WHERE gm.user_id = ?
		ORDER BY g.id ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	groups := []models.Group{}
	for rows.Next() {
		var g models.Group
		if err := rows.Scan(&g.ID, &g.Name); err != nil {
			return nil, err
		}
		groups = append(groups, g)
	}
	return groups, rows.Err()
}

func GetUserGroupIDs(db *sql.DB, userID int64) ([]int64, error) {
	rows, err := db.Query(
		"SELECT group_id FROM group_members WHERE user_id = ? ORDER BY group_id ASC",
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func CreateGroup(db *sql.DB, name string, memberIDs []int64) (*models.Group, error) {
	tx, err := db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec("INSERT INTO groups (name) VALUES (?)", name)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	for _, uid := range memberIDs {
		if _, err := tx.Exec(
			"INSERT OR IGNORE INTO group_members (group_id, user_id) SELECT ?, id FROM users WHERE id = ?",
			id, uid,
		); err != nil {
			return nil, err
		}
	}
	var memberCount int
	if err := tx.QueryRow("SELECT COUNT(*) FROM group_members WHERE group_id = ?", id).Scan(&memberCount); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &models.Group{ID: id, Name: name, MemberCount: memberCount}, nil
}

func RenameGroup(db *sql.DB, id int64, name string) (*models.Group, error) {
	res, err := db.Exec("UPDATE groups SET name = ? WHERE id = ?", name, id)
	if err != nil {
		return nil, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n == 0 {
		return nil, sql.ErrNoRows
	}
	var g models.Group
	err = db.QueryRow(`
		SELECT g.id, g.name, COUNT(gm.user_id)
		FROM groups g
		LEFT JOIN group_members gm ON gm.group_id = g.id
		WHERE g.id = ?
		GROUP BY g.id, g.name`, id).Scan(&g.ID, &g.Name, &g.MemberCount)
	if err != nil {
		return nil, err
	}
	return &g, nil
}

func DeleteGroup(db *sql.DB, id int64) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var total int
	if err := tx.QueryRow("SELECT COUNT(*) FROM groups").Scan(&total); err != nil {
		return err
	}
	if total <= 1 {
		return ErrLastGroup
	}
	res, err := tx.Exec("DELETE FROM groups WHERE id = ?", id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return sql.ErrNoRows
	}
	if _, err := tx.Exec("DELETE FROM group_members WHERE group_id = ?", id); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM list_visible_groups WHERE group_id = ?", id); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM signup_token_groups WHERE group_id = ?", id); err != nil {
		return err
	}
	return tx.Commit()
}

func SetUserGroups(db *sql.DB, userID int64, groupIDs []int64) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var exists int
	if err := tx.QueryRow("SELECT 1 FROM users WHERE id = ?", userID).Scan(&exists); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM group_members WHERE user_id = ?", userID); err != nil {
		return err
	}
	for _, gid := range groupIDs {
		if _, err := tx.Exec(
			"INSERT OR IGNORE INTO group_members (group_id, user_id) SELECT id, ? FROM groups WHERE id = ?",
			userID, gid,
		); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(
		"DELETE FROM list_visible_groups WHERE user_id = ? AND group_id NOT IN (SELECT group_id FROM group_members WHERE user_id = ?)",
		userID, userID,
	); err != nil {
		return err
	}
	return tx.Commit()
}

func GetUserListVisibility(db *sql.DB, userID int64) (string, []int64, error) {
	var mode string
	if err := db.QueryRow("SELECT COALESCE(list_visibility, 'groups') FROM users WHERE id = ?", userID).Scan(&mode); err != nil {
		return "", nil, err
	}
	if mode != "selected" {
		mode = "groups"
	}
	rows, err := db.Query(`
		SELECT lvg.group_id
		FROM list_visible_groups lvg
		JOIN group_members gm ON gm.user_id = lvg.user_id AND gm.group_id = lvg.group_id
		WHERE lvg.user_id = ?
		ORDER BY lvg.group_id ASC`, userID)
	if err != nil {
		return "", nil, err
	}
	defer rows.Close()

	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return "", nil, err
		}
		ids = append(ids, id)
	}
	return mode, ids, rows.Err()
}

func SetUserListVisibility(db *sql.DB, userID int64, mode string, groupIDs []int64) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec("UPDATE users SET list_visibility = ? WHERE id = ?", mode, userID); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM list_visible_groups WHERE user_id = ?", userID); err != nil {
		return err
	}
	if mode == "selected" {
		for _, gid := range groupIDs {
			if _, err := tx.Exec(
				"INSERT OR IGNORE INTO list_visible_groups (user_id, group_id) SELECT ?, group_id FROM group_members WHERE user_id = ? AND group_id = ?",
				userID, userID, gid,
			); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

// CanViewUser reports whether viewerID can see ownerID's profile and wishlist.
func CanViewUser(db *sql.DB, viewerID, ownerID int64) (bool, error) {
	if viewerID == ownerID {
		return true, nil
	}
	var allowed bool
	err := db.QueryRow(`
		SELECT EXISTS(
			SELECT 1
			FROM group_members gm_v
			JOIN group_members gm_o ON gm_v.group_id = gm_o.group_id
			JOIN users o ON o.id = gm_o.user_id
			WHERE gm_v.user_id = ?
			  AND gm_o.user_id = ?
			  AND (
				  COALESCE(o.list_visibility, 'groups') <> 'selected'
				  OR EXISTS (
					  SELECT 1 FROM list_visible_groups lvg
					  WHERE lvg.user_id = o.id AND lvg.group_id = gm_o.group_id
				  )
			  )
		)`, viewerID, ownerID).Scan(&allowed)
	return allowed, err
}

// GetSharedGroupUserIDs returns every user ID that shares at least one group with userID.
func GetSharedGroupUserIDs(db *sql.DB, userID int64) (map[int64]bool, error) {
	rows, err := db.Query(`
		SELECT DISTINCT b.user_id
		FROM group_members a
		JOIN group_members b ON a.group_id = b.group_id
		WHERE a.user_id = ?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	peers := make(map[int64]bool)
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		peers[id] = true
	}
	return peers, rows.Err()
}

// GetVisibleUsers returns the users visible to viewerID (including viewerID),
// with GroupIDs containing only the shared groups granting visibility.
func GetVisibleUsers(db *sql.DB, viewerID int64) ([]models.User, error) {
	rows, err := db.Query(`
		SELECT gm_o.user_id, gm_o.group_id
		FROM group_members gm_v
		JOIN group_members gm_o ON gm_v.group_id = gm_o.group_id
		JOIN users o ON o.id = gm_o.user_id
		WHERE gm_v.user_id = ?
		  AND (
			  gm_o.user_id = gm_v.user_id
			  OR COALESCE(o.list_visibility, 'groups') <> 'selected'
			  OR EXISTS (
				  SELECT 1 FROM list_visible_groups lvg
				  WHERE lvg.user_id = o.id AND lvg.group_id = gm_o.group_id
			  )
		  )
		ORDER BY gm_o.group_id ASC`, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	shared := make(map[int64][]int64)
	for rows.Next() {
		var uid, gid int64
		if err := rows.Scan(&uid, &gid); err != nil {
			return nil, err
		}
		shared[uid] = append(shared[uid], gid)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	all, err := GetAllUsers(db)
	if err != nil {
		return nil, err
	}
	visible := make([]models.User, 0, len(shared)+1)
	for _, u := range all {
		gids, ok := shared[u.ID]
		if !ok && u.ID != viewerID {
			continue
		}
		u.GroupIDs = gids
		visible = append(visible, u)
	}
	return visible, nil
}

// GetAllUsersWithGroups returns every user with all of their group IDs (for admin views).
func GetAllUsersWithGroups(db *sql.DB) ([]models.User, error) {
	users, err := GetAllUsers(db)
	if err != nil {
		return nil, err
	}
	rows, err := db.Query("SELECT user_id, group_id FROM group_members ORDER BY group_id ASC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byUser := make(map[int64][]int64)
	for rows.Next() {
		var uid, gid int64
		if err := rows.Scan(&uid, &gid); err != nil {
			return nil, err
		}
		byUser[uid] = append(byUser[uid], gid)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range users {
		users[i].GroupIDs = byUser[users[i].ID]
	}
	return users, nil
}
