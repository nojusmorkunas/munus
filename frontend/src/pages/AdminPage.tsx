import { useEffect, useRef, useState } from "react"
import { api, type Group, type User } from "@/lib/api"
import { useAuth } from "@/App"
import { useSettings } from "@/contexts/SettingsContext"
import { CURRENCIES } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import UserAvatar from "@/components/UserAvatar"
import { HintIcon } from "@/components/HintIcon"
import { useToast } from "@/components/Toaster"
import {
  Loader2,
  Plus,
  Trash2,
  KeyRound,
  Link2,
  Copy,
  Check,
  MoreHorizontal,
  Share,
  Users,
  Pencil,
} from "lucide-react"

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"

const LOCALE_OPTIONS = [
  { value: "lt-LT", label: "Lithuanian" },
  { value: "en-US", label: "English (US)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "de-DE", label: "German" },
  { value: "fr-FR", label: "French" },
  { value: "pl-PL", label: "Polish" },
]

// A sample price, so each option shows what it actually changes.
function samplePrice(locale: string, currency: string) {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(1234.5)
  } catch {
    return ""
  }
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}

function toggleId(ids: number[], id: number) {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
}

function GroupChecklist({
  groups,
  selected,
  onToggle,
}: {
  groups: Group[]
  selected: number[]
  onToggle: (id: number) => void
}) {
  return (
    <div className="space-y-1.5 max-h-48 overflow-y-auto">
      {groups.map((g) => (
        <label
          key={g.id}
          className="flex items-center gap-3 rounded-md border px-3 py-2 cursor-pointer hover:bg-accent/50"
        >
          <Checkbox checked={selected.includes(g.id)} onCheckedChange={() => onToggle(g.id)} />
          <span className="text-sm">{g.name}</span>
        </label>
      ))}
    </div>
  )
}

function DefaultsSection() {
  const { appSettings, refreshSettings } = useSettings()
  const toast = useToast()
  const [currency, setCurrency] = useState(appSettings.currency)
  const [locale, setLocale] = useState(appSettings.locale)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setCurrency(appSettings.currency)
    setLocale(appSettings.locale)
  }, [appSettings.currency, appSettings.locale])

  const dirty = currency !== appSettings.currency || locale !== appSettings.locale
  // Keep a currency that was saved before the list existed selectable.
  const currencies = CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES]

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      await api.settings.update({ currency, locale })
      refreshSettings()
      toast({ message: "Defaults saved" })
    } catch (err) {
      toast({ variant: "error", message: errorMessage(err, "Couldn't save the defaults. Try again.") })
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-1.5 text-lg font-semibold">
        Defaults
        <HintIcon label="About defaults">
          Used for anyone who hasn't picked their own currency or price format in their profile.
        </HintIcon>
      </h2>
      <Card className="p-4">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="as-currency">Currency</Label>
              <select id="as-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={selectClass}>
                {currencies.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="as-locale">Price format</Label>
              <select id="as-locale" value={locale} onChange={(e) => setLocale(e.target.value)} className={selectClass}>
                {LOCALE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} ({samplePrice(o.value, currency)})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={loading || !dirty} className="w-full sm:w-auto">
              {loading && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </div>
        </form>
      </Card>
    </section>
  )
}

function CreateUserDialog({
  open,
  groups,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  groups: Group[]
  onOpenChange: (v: boolean) => void
  onCreated: (u: User) => void
}) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [birthday, setBirthday] = useState("")
  const [isAdmin, setIsAdmin] = useState(false)
  const [groupIds, setGroupIds] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  function reset() {
    setUsername("")
    setPassword("")
    setDisplayName("")
    setBirthday("")
    setIsAdmin(false)
    setGroupIds([])
    setError("")
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      const user = await api.admin.createUser({
        username,
        password,
        displayName,
        birthday,
        isAdmin,
        ...(groups.length > 1 ? { groupIds } : {}),
      })
      onCreated(user)
      onOpenChange(false)
      reset()
    } catch (err) {
      setError(errorMessage(err, "Something went wrong."))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a person</DialogTitle>
          <DialogDescription>
            You'll need to give them their username and password. To let them pick their own, send an invite link instead.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cu-display">Name</Label>
            <Input id="cu-display" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cu-username">Username</Label>
              <Input id="cu-username" value={username} onChange={(e) => setUsername(e.target.value)} required autoCapitalize="none" autoCorrect="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cu-password">Password</Label>
              <PasswordInput id="cu-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-birthday">Birthday (optional)</Label>
            <Input id="cu-birthday" type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} />
          </div>
          {groups.length > 1 && (
            <div className="space-y-1.5">
              <Label>Groups</Label>
              <GroupChecklist
                groups={groups}
                selected={groupIds}
                onToggle={(id) => setGroupIds((prev) => toggleId(prev, id))}
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5">
            <Label htmlFor="cu-admin" className="flex items-center gap-1.5">
              Admin
              <HintIcon label="About admins">Admins can add and remove people, manage groups, reset passwords and change the defaults.</HintIcon>
            </Label>
            <Switch id="cu-admin" checked={isAdmin} onCheckedChange={setIsAdmin} />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="animate-spin" />}
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditUserGroupsDialog({
  user,
  groups,
  onOpenChange,
  onSaved,
}: {
  user: User | null
  groups: Group[]
  onOpenChange: (v: boolean) => void
  onSaved: (userId: number, groupIds: number[]) => void
}) {
  const [selected, setSelected] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (user) {
      setSelected(user.groupIds ?? [])
      setError("")
    }
  }, [user])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setError("")
    setLoading(true)
    try {
      await api.admin.setUserGroups(user.id, selected)
      onSaved(user.id, selected)
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err, "Something went wrong."))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{user?.displayName}'s groups</DialogTitle>
          <DialogDescription>
            They can see lists from people who share a group with them.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <GroupChecklist
            groups={groups}
            selected={selected}
            onToggle={(id) => setSelected((prev) => toggleId(prev, id))}
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CreateGroupDialog({
  open,
  users,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  users: User[]
  onOpenChange: (v: boolean) => void
  onCreated: (g: Group, memberIds: number[]) => void
}) {
  const [name, setName] = useState("")
  const [memberIds, setMemberIds] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  function reset() {
    setName("")
    setMemberIds([])
    setError("")
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setError("")
    setLoading(true)
    try {
      const group = await api.admin.createGroup(name.trim(), memberIds)
      onCreated(group, memberIds)
      onOpenChange(false)
      reset()
    } catch (err) {
      setError(errorMessage(err, "Something went wrong."))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>
            People in this group can see each other's lists. You can change who's in it any time.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cg-name">Name</Label>
            <Input
              id="cg-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Friends, Coworkers"
              maxLength={50}
              required
            />
          </div>
          {users.length > 0 && (
            <div className="space-y-1.5">
              <Label>Members (optional)</Label>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {users.map((u) => (
                  <label
                    key={u.id}
                    className="flex items-center gap-3 rounded-md border px-3 py-2 cursor-pointer hover:bg-accent/50"
                  >
                    <Checkbox
                      checked={memberIds.includes(u.id)}
                      onCheckedChange={() => setMemberIds((prev) => toggleId(prev, u.id))}
                    />
                    <UserAvatar user={u} className="w-6 h-6 shrink-0" />
                    <span className="text-sm truncate">{u.displayName}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={loading || !name.trim()}>
              {loading && <Loader2 className="animate-spin" />}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RenameGroupDialog({
  group,
  onOpenChange,
  onRenamed,
}: {
  group: Group | null
  onOpenChange: (v: boolean) => void
  onRenamed: (g: Group) => void
}) {
  const [name, setName] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (group) {
      setName(group.name)
      setError("")
    }
  }, [group])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!group || !name.trim()) return
    setError("")
    setLoading(true)
    try {
      const updated = await api.admin.renameGroup(group.id, name.trim())
      onRenamed(updated)
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err, "Something went wrong."))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={!!group} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Rename group</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rg-name">Name</Label>
            <Input
              id="rg-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              required
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={loading || !name.trim()}>
              {loading && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ResetPasswordDialog({
  user,
  onOpenChange,
  onDone,
}: {
  user: User | null
  onOpenChange: (v: boolean) => void
  onDone: (u: User) => void
}) {
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (user) { setPassword(""); setError("") }
  }, [user])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setError("")
    setLoading(true)
    try {
      await api.admin.updatePassword(user.id, password)
      onDone(user)
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err, "Something went wrong."))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Reset {user?.displayName}'s password</DialogTitle>
          <DialogDescription>They'll use this new password next time they log in.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rp-password">New password</Label>
            <PasswordInput id="rp-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="animate-spin" />}
              Reset password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function InviteLinkDialog({
  open,
  groups,
  onOpenChange,
}: {
  open: boolean
  groups: Group[]
  onOpenChange: (v: boolean) => void
}) {
  const multiGroup = groups.length > 1
  const [selectedGroups, setSelectedGroups] = useState<number[]>([])
  const [link, setLink] = useState("")
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")
  const requested = useRef(false)
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function"

  async function generate(groupIds?: number[]) {
    setLoading(true)
    setError("")
    try {
      const { token } = await api.admin.createSignupLink(groupIds)
      setLink(`${window.location.origin}/signup/${token}`)
    } catch {
      setError("Couldn't make a link. Try again.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // With one group, opening the dialog makes the link right away. With multiple
    // groups, let the admin pick which groups the invitee will join first.
    if (open && !multiGroup && !requested.current) {
      requested.current = true
      generate()
    }
    if (!open) {
      requested.current = false
      setSelectedGroups([])
      setLink("")
      setCopied(false)
      setError("")
    }
  }, [open, multiGroup])

  async function copy() {
    await navigator.clipboard.writeText(link)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function share() {
    try {
      await navigator.share({ title: "Join Munus", url: link })
    } catch {
      // Closing the share sheet counts as an error; nothing to do.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>
            Send this link to one person. They pick their own name and password. It works once and expires in 7 days.
          </DialogDescription>
        </DialogHeader>
        {multiGroup && !link ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Groups</Label>
              <GroupChecklist
                groups={groups}
                selected={selectedGroups}
                onToggle={(id) => setSelectedGroups((prev) => toggleId(prev, id))}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button onClick={() => generate(selectedGroups)} disabled={loading} className="w-full">
              {loading && <Loader2 className="animate-spin" />}
              Create invite link
            </Button>
          </div>
        ) : error ? (
          <div className="space-y-3">
            <p className="text-sm text-destructive">{error}</p>
            <Button onClick={() => generate(multiGroup ? selectedGroups : undefined)} disabled={loading} className="w-full">
              {loading && <Loader2 className="animate-spin" />}
              Try again
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Input value={loading ? "Making a link…" : link} readOnly className="text-xs" onFocus={(e) => e.currentTarget.select()} />
            <div className="flex gap-2">
              <Button onClick={copy} disabled={!link} className="flex-1">
                {copied ? <Check /> : <Copy />}
                {copied ? "Copied" : "Copy link"}
              </Button>
              {canShare && (
                <Button variant="outline" onClick={share} disabled={!link} className="flex-1">
                  <Share />
                  Share
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function PersonRow({
  user: u,
  isSelf,
  groupsById,
  showGroups,
  onEditGroups,
  onReset,
  onDelete,
}: {
  user: User
  isSelf: boolean
  groupsById: Map<number, Group>
  showGroups: boolean
  onEditGroups: () => void
  onReset: () => void
  onDelete: () => void
}) {
  const userGroups = (u.groupIds ?? [])
    .map((id) => groupsById.get(id))
    .filter((g): g is Group => !!g)

  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <UserAvatar user={u} className="w-9 h-9 shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <p className="font-medium leading-tight truncate">{u.displayName}</p>
          {u.isAdmin && <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[11px]">Admin</Badge>}
        </div>
        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
          <p className="text-xs text-muted-foreground truncate">@{u.username}</p>
          {showGroups && (
            userGroups.length > 0 ? (
              userGroups.map((g) => (
                <Badge key={g.id} variant="outline" className="px-1.5 py-0 text-[11px] font-normal">
                  {g.name}
                </Badge>
              ))
            ) : (
              <span className="text-[11px] text-muted-foreground">· No groups</span>
            )
          )}
        </div>
      </div>
      {/* modal={false} so a dialog opened from the menu doesn't leave the page unclickable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground">
            <MoreHorizontal />
            <span className="sr-only">Options for {u.displayName}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {showGroups && (
            <DropdownMenuItem onSelect={onEditGroups}>
              <Users size={15} />
              Groups
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onReset}>
            <KeyRound size={15} />
            Reset password
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={onDelete}
            disabled={isSelf}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 size={15} />
            {isSelf ? "You can't delete yourself" : "Delete"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export default function AdminPage() {
  const { user: currentUser } = useAuth()
  const toast = useToast()
  const [users, setUsers] = useState<User[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [groupCreateOpen, setGroupCreateOpen] = useState(false)
  const [editGroupsTarget, setEditGroupsTarget] = useState<User | null>(null)
  const [renameGroupTarget, setRenameGroupTarget] = useState<Group | null>(null)
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<Group | null>(null)
  const [resetTarget, setResetTarget] = useState<User | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null)

  useEffect(() => {
    Promise.all([api.admin.listUsers(), api.admin.listGroups()])
      .then(([u, g]) => {
        setUsers(u)
        setGroups(g)
      })
      .finally(() => setLoading(false))
  }, [])

  function sorted(list: User[]) {
    return [...list].sort((a, b) => a.displayName.localeCompare(b.displayName))
  }

  const groupsById = new Map(groups.map((g) => [g.id, g]))
  const showGroups = groups.length > 1 || users.some((u) => (u.groupIds?.length ?? 0) !== 1)

  async function handleDelete(target: User) {
    const before = users
    setUsers((prev) => prev.filter((u) => u.id !== target.id))
    try {
      await api.admin.deleteUser(target.id)
      toast({ message: `Deleted ${target.displayName}` })
    } catch (err) {
      setUsers(before)
      toast({ variant: "error", message: errorMessage(err, `Couldn't delete ${target.displayName}. Try again.`) })
    }
  }

  async function handleDeleteGroup(target: Group) {
    const beforeGroups = groups
    const beforeUsers = users
    setGroups((prev) => prev.filter((g) => g.id !== target.id))
    setUsers((prev) =>
      prev.map((u) => ({ ...u, groupIds: (u.groupIds ?? []).filter((id) => id !== target.id) }))
    )
    try {
      await api.admin.deleteGroup(target.id)
      toast({ message: `Deleted ${target.name}` })
    } catch (err) {
      setGroups(beforeGroups)
      setUsers(beforeUsers)
      toast({ variant: "error", message: errorMessage(err, `Couldn't delete ${target.name}. Try again.`) })
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-8 animate-in fade-in duration-200">
      <h1 className="text-2xl font-bold">Admin</h1>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            People{!loading && <span className="text-muted-foreground font-normal"> ({users.length})</span>}
          </h2>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setInviteOpen(true)}>
              <Link2 />
              Invite link
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus />
              Add
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="h-48 rounded-xl bg-muted animate-pulse" />
        ) : (
          <Card className="divide-y overflow-hidden">
            {users.map((u) => (
              <PersonRow
                key={u.id}
                user={u}
                isSelf={u.id === currentUser.id}
                groupsById={groupsById}
                showGroups={showGroups}
                onEditGroups={() => setEditGroupsTarget(u)}
                onReset={() => setResetTarget(u)}
                onDelete={() => setDeleteTarget(u)}
              />
            ))}
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-lg font-semibold">
            Groups{!loading && <span className="text-muted-foreground font-normal"> ({groups.length})</span>}
            <HintIcon label="About groups">
              People only see lists from others who share a group. With one group, everyone sees everyone.
            </HintIcon>
          </h2>
          <Button size="sm" variant="outline" onClick={() => setGroupCreateOpen(true)}>
            <Plus />
            New group
          </Button>
        </div>

        {loading ? (
          <div className="h-20 rounded-xl bg-muted animate-pulse" />
        ) : (
          <Card className="divide-y overflow-hidden">
            {groups.map((g) => {
              const memberCount = users.filter((u) => u.groupIds?.includes(g.id)).length
              const isOnly = groups.length <= 1
              return (
                <div key={g.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium leading-tight truncate">{g.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {memberCount} {memberCount === 1 ? "person" : "people"}
                    </p>
                  </div>
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground">
                        <MoreHorizontal />
                        <span className="sr-only">Options for {g.name}</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setRenameGroupTarget(g)}>
                        <Pencil size={15} />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => setDeleteGroupTarget(g)}
                        disabled={isOnly}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 size={15} />
                        {isOnly ? "Can't delete the only group" : "Delete"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )
            })}
          </Card>
        )}
      </section>

      <DefaultsSection />

      <CreateUserDialog
        open={createOpen}
        groups={groups}
        onOpenChange={setCreateOpen}
        onCreated={(u) => {
          setUsers((prev) => sorted([...prev, u]))
          toast({ message: `Added ${u.displayName}` })
        }}
      />

      <InviteLinkDialog open={inviteOpen} groups={groups} onOpenChange={setInviteOpen} />

      <EditUserGroupsDialog
        user={editGroupsTarget}
        groups={groups}
        onOpenChange={(v) => { if (!v) setEditGroupsTarget(null) }}
        onSaved={(userId, groupIds) => {
          setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, groupIds } : u)))
          toast({ message: "Groups updated" })
        }}
      />

      <CreateGroupDialog
        open={groupCreateOpen}
        users={users}
        onOpenChange={setGroupCreateOpen}
        onCreated={(g, memberIds) => {
          setGroups((prev) => [...prev, g])
          if (memberIds.length > 0) {
            setUsers((prev) =>
              prev.map((u) =>
                memberIds.includes(u.id)
                  ? { ...u, groupIds: [...(u.groupIds ?? []), g.id] }
                  : u
              )
            )
          }
          toast({ message: `Created ${g.name}` })
        }}
      />

      <RenameGroupDialog
        group={renameGroupTarget}
        onOpenChange={(v) => { if (!v) setRenameGroupTarget(null) }}
        onRenamed={(updated) => {
          setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)))
          toast({ message: `Renamed to ${updated.name}` })
        }}
      />

      <ResetPasswordDialog
        user={resetTarget}
        onOpenChange={(v) => { if (!v) setResetTarget(null) }}
        onDone={(u) => toast({ message: `Password reset for ${u.displayName}` })}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => { if (!v) setDeleteTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.displayName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Their account and gift list will be removed and they'll be logged out. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && handleDelete(deleteTarget)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteGroupTarget} onOpenChange={(v) => { if (!v) setDeleteGroupTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteGroupTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              People in this group won't be deleted, just removed from the group.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteGroupTarget && handleDeleteGroup(deleteGroupTarget)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
