# Using the wiki


A page can be written from the browser or over the REST API, and both go
through the same code — there is no "API version" of a page that behaves
differently from the one the UI produces.

## Spaces, sections and pages

Pages live in **spaces**. A good structure is one space per project or product
area, top-level pages inside it as sections — Architecture, Backend, Frontend,
Mobile, Runbooks, Decisions — and technical and human pages on the same subject
kept as pairs in the same section:

```
API · Public API
├── Architecture
│   ├── Request pipeline          (technical)
│   └── How a request is handled  (human)
├── Backend
├── Runbooks
└── Decisions
```

The same path can exist in two spaces: `/backend` in `API` and `/backend` in
`MOBILE` are different pages. Administrators create spaces from the home page
and manage each one under its **Settings**: name, description, icon, the page
shown as the space's home, the linked repository, and archiving. An archived
space stays readable but drops out of the space list and of searches across
all spaces, and takes no new pages. Under
**Settings → Access** a space says what everybody can do there (write, only
read, or not see it) and names people who get more or less than that.

## Members

**Members**, in the header, lists the people of the workspace. Anybody can see
it; administrators manage it.

There is no open sign-up page: people join by invitation. An administrator enters an e-mail address and a role and gets a
**link**, shown once — copy it and send it yourself, over a channel you trust,
because whoever has the link can create the account. It works once, for that
address, for seven days; inviting the same address again replaces the earlier
link, and **Revoke** cancels one that has not been used. The person who opens
it chooses their own name and password and lands in the wiki, signed in.

Three roles, shown as Reader, Writer and Administrator. A **viewer** reads: pages, discussions, comments, history, search
and exports, in every space they can see, plus their own inbox and account. A
viewer changes nothing — no pages, no comments, no discussions — which is what
makes it the role for the people a wiki is written *for*: a product manager, a
tester, a customer's engineer. An **editor** also writes pages, takes part in
discussions and reviews what agents change. An **administrator** can also manage
members, agent tokens, spaces and their settings. A workspace always has at
least one administrator: the last one cannot be demoted or removed.

A viewer can be mentioned, and hears about it in their inbox, but cannot answer
in the thread. If somebody needs to answer, make them an editor, or give them a
named role that allows comments.

**Named roles** are for what the three do not cover. An administrator makes them
on **Members → Named roles**, up to ten. Each starts from Reader or Writer:

- from Reader, it can also comment and take part in discussions, and connect
  agents;
- from Writer, it can be kept from deleting pages, files, images and skills and
  from moving pages to another space, and be allowed to create spaces and connect
  agents.

A named role is chosen wherever a role is: next to a person, in an invitation,
when a request is approved. Changing it applies to everybody who holds it, and to
their agents, from the next request on. Deleting a role that somebody holds asks
which role they get instead. No named role can manage the organization, and a
space that is read-only for everybody stays closed to comments from people who
may only comment.

**Remove** deletes the account and signs the person out everywhere. What they
wrote stays, under their name. The wiki keeps that name after the account is gone.

**Your account** is behind your name in the header. Change your name there —
it is what appears next to what you write from then on, and what others type to
mention you; what you wrote before keeps the name it was written under — and
your password, by giving the current one. Changing it signs you out everywhere
else.

**A forgotten password** is replaced through a link. If the server can send mail,
press **Forgot your password?** on the sign-in page and the link comes to your
address; it works once, for an hour. Otherwise ask an administrator: on
**Members**, **Password reset link** in the menu next to a person gives a link,
shown once, that works once, for 24 hours, to pass on. Either way you choose a new password, every
session of the account ends, and you sign in with the new one. The account, and
everything tied to it, stays as it was. An administrator with nobody to ask makes
the link [on the server](deploy.md#recovering-the-last-administrator).

**Two-step sign-in** is on the same account page. It takes an authenticator app:
Passwords on an iPhone or a Mac, Google Authenticator, 2FAS, Aegis and others. Four
steps follow the password: open the app, add clewwiki to it by the QR code or the
key, save the ten backup codes somewhere other than your phone, and type the six
digits the app shows. From then on the password alone does not sign you in. If the
app's codes are refused, turn on automatic time on the phone. A backup code replaces the app once. On your own computer, tick **Do not
ask on this device for 30 days**; changing the password ends that everywhere. If
the phone and the codes are both gone, an administrator turns the second step off
on **Members**. People who come in through the organization's single sign-on are
not asked here: their provider decides.

**An administrator can require it from everybody** who signs in with a password:
**Members → Second step**. Whoever has not set it up sees only the setup screen
until they have, sessions already open included. Set it up for yourself first.
Agents keep working.

## News in a chat

A space can report what happens in it to Slack, Mattermost, Rocket.Chat or
Discord. Create an incoming webhook there, then paste its address under
**Settings → News in a chat** of the space, choose what to report and press
**Send a test message**. Whoever runs the space can set this up. For Discord, add
`/slack` to the end of the address.

News goes out at most once a minute, everything since the last time in one
message. It carries titles, names and links and never the text of a page, and
everybody in the chat sees it, also when the space is restricted. If the address
stops answering, the wiki tries every five minutes and then sends the last 24
hours; after three days it stops and the settings say so. For a program of your
own, see [the format](api.md#webhooks).

## Restricted spaces

A space is open to everybody in the workspace unless an administrator restricts
it (**Settings → Access**). A restricted space is visible to its members and to
workspace administrators; to everybody else it does not exist. It is not in the
list of spaces, its pages are not found by search, nobody sees who is editing in
it, and a link to one of its pages answers "not found" — the same answer a page
in another workspace gets, so that a refusal never confirms there was something
to refuse.

- **Each person listed has a role in the space**: reader, writer, or somebody who
  runs it. A reader of the whole workspace still only reads there, whatever the
  list says.
- **Administrators see every space.** They issue agent tokens, and a token with
  no space list reaches every space; hiding a space from the people who can mint
  a key to it would promise something the product does not do. It also means a
  restricted space can never lose the last person able to manage it.
- **Agent tokens are not people.** A token is limited to spaces when it is
  created, on the Agent tokens page. A token with no space list reaches a
  restricted space like any other; give an agent that should not a list.
- **The member list is kept** when the restriction is lifted, and takes effect
  again when it is put back. Listing people does not restrict the space, so a
  list can be prepared first and nobody is locked out in between.
- Changing who may see a space ends its live editing sessions: browsers
  reconnect by themselves and are let back in, or not. Nothing typed is lost.

## Who did what

**Manage → Audit log** shows administrators what was done in the organization, day
by day: sign-ins, roles and tokens, spaces, pages, files. Pick a kind of event,
people or agents, and the dates; a click on a name leaves only what they did.
Page locks and single requests by agents are left out until you choose them or
**Everything**. **Download CSV** takes what the filters match.

## Rules and skills

Two things sit beside a space's pages rather than inside its tree, because they
are not documentation about the project — they are how the project tells an
agent how to work in it. Both are in the sidebar of every space.

**Rules** are one page: the stack and its versions, the conventions, what agents
must not do, where decisions live, what review expects. An administrator picks
which page it is under the space's **Settings → Project rules**, or creates one
there from a short starter template — headings and placeholders to fill in, no
invented facts. Because the rules are an ordinary page they are written in the
same editor, get a revision history, and a change to them reads as a diff. An
agent fetches them in one call:

```
wiki.get_rules { "space": "MOBILE" }
```

```sh
curl -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
  https://wiki.example.com/api/v1/spaces/MOBILE/rules
```

**Skills** are reusable instruction packages. A skill is a `SKILL.md`: front
matter with a name and a description saying *when* to use it, then a Markdown
body of instructions for one recurring job — a release checklist, the steps for
adding a database migration, how this team writes a commit message. Write a page
when the reader would ask "what is this?"; write a skill when they would ask
"how do I do this, again?".

Skills are created and edited under **Skills** in a space, with the same editor
pages use. The front matter is not typed by hand: name, description, version and
tags are fields, and the file is assembled from them.

**A finished skill is uploaded as an archive.** **Skills → Upload an archive**
takes a ZIP with `SKILL.md` at the top or in one folder, and the files it refers
to beside it: text and pictures, up to 100 files, 1 MB each and 5 MB in all.
Front matter fields that have no place here, such as `allowed-tools`, are left
out, and the page names them. If the space already has a skill with that slug,
the archive replaces it, files included.

Before anything is saved, the page lists the lines worth reading: programs,
commands that download something and run it, references to keys and passwords,
deletions, invisible characters, hidden comments, and sentences that tell an
agent to ignore its rules or keep something from the person. You tick that you
have read them, then publish. An agent can upload an archive or write a skill
over REST too, but only one with nothing on that list. The check looks for known patterns, so read a skill
from outside in full even when the list is empty.

**Six skills come with clewwiki.** They teach an agent to write tasks, wiki
pages, reports and slides that people understand on the first read, in English and
Russian. **Skills → Writing skills** shows them and adds them to the space. After
that they belong to the space, so edit them to suit your team. Adding again leaves your
edits alone. **Replace with ours** puts the shipped text back, and your
version stays in the skill's history. One file is a program,
`01-readable-core/scripts/readcheck.py`: it reads a text and prints hints. The
main rules are also in the format guide that agents read before they write a page.

The page of a skill starts with the same list, then shows its files and the
install command, and has **Download ZIP** and **Upload a new version**.

Agent hosts load skills from directories on disk, which no tool call can write
to, so the MCP package is also the command that puts them there:

```sh
CLEWWIKI_URL=https://wiki.example.com CLEWWIKI_TOKEN=$CLEWWIKI_TOKEN \
  npx -y @clewwiki/mcp-server skills install --space MOBILE
```

It writes `~/.claude/skills/<slug>/SKILL.md` for every skill of the space, with
the skill's files beside it, and prints what it wrote. `--dir` writes somewhere else, `--only a,b` installs a
chosen few, and `--force` is needed to overwrite a file the command did not
write or that somebody edited after it did. `clewwiki-mcp skills list
--space MOBILE` shows what a space publishes without writing anything. Agents
can also read skills without installing them, with `wiki.list_skills` and
`wiki.get_skill`.

Skill bodies are stored text like page bodies: they are returned as data, never
executed, and the install command writes files and stops there.

## Import

Documentation that already exists somewhere else can be brought into a space
from four sources. The button is on the space overview and in **Space
settings**; the page is `/spaces/{KEY}/import`.

**An import is staged, not applied.** Whatever the source contained is read
into a tree of pages you can see before any of it exists: each one with the
path it would take, the Markdown it would get, and a note about everything the
conversion could not carry across faithfully. You untick what you do not want,
change a path where the page belongs somewhere else, and press the import
button. Only then are pages created. A page already sitting at a target path is
left alone unless you choose to replace it, and a page somebody holds a claim on
is skipped with their name against it — an import does not take an edit away
from the person making it. Every page it creates is audited as `page.imported`.

| Source | Converts | Does not |
|---|---|---|
| **Confluence** (Cloud over REST API v2; Server and Data Center over v1) | The page hierarchy of one space; headings, lists, tables, task lists, blockquotes, rules; the `code` macro with its language and `noformat`; `info`, `note`, `tip`, `warning` and `panel` panels as GitHub alerts; `expand` as a heading and its content; links between imported pages, rewritten to the new pages. PNG, JPEG, GIF and WebP images attached to a page and shown on it are downloaded and become the page's own images | Other attachments become the page's [files](#files) when the instance takes files — with their earlier versions, as far as the site serves them as recorded — on Cloud, where no size is recorded per version, an earlier version served as the current bytes is left out; an attachment too large for the instance or its store is left out with a warning. With files off, they, SVG images, and an image attached to a *different* page are not downloaded — they are rewritten to their absolute Confluence URL and warned about, so they keep working only while that site does. The same happens to an image that could not be fetched, with the reason. A macro with no Markdown equivalent (Jira lists, page trees, includes, charts) becomes a visible `> [!NOTE]` naming it, never a silent omission. Comments, labels, restrictions and page history are not read. The same converter runs for both deployments, because a page body is stored the same way on each. |
| **Notion export** | The ZIP from "Export as Markdown & CSV", with or without subpages. The folder structure becomes the tree, and Notion's hash suffixes are stripped from every name and path. Emoji callouts become GitHub alerts, with the emoji choosing the kind. A database's CSV becomes a GFM table on its own page when it is small, and the row pages land below it. Links between exported pages are rewritten. PNG, JPEG, GIF and WebP images a page shows are carried across and become the page's own images | A toggle becomes a bold summary followed by its content, always open, with a warning — page bodies render Markdown and drop raw HTML, so a real `<details>` would vanish. A database past 100 rows or 12 columns is described rather than inlined. A file a page links to — a PDF, a spreadsheet — becomes one of that page's [files](#files), and the link points at it; files no page links to, and an image no page shows, are not carried. |
| **Markdown folder** | A ZIP of `.md`, `.mdx` or `.markdown` files. Directories become the tree; `README.md`, `index.md` and `_index.md` become the page for the directory they sit in; front matter `title` wins over the file name, and the first `#` heading wins over that only when there is no front matter. Relative links between documents are rewritten to the pages they become. PNG, JPEG, GIF and WebP images referenced by a relative path are carried across, from anywhere in the archive | An image that is not in the archive, or is another format (SVG included), stays as it was written and gets a warning. A file a document links to that is neither Markdown nor an image becomes one of that page's [files](#files), and the link points at it; two with the same name are told apart as `spec (2).pdf`. MDX components are not rendered — a file containing them is imported with a warning that the raw HTML will not survive. Anything no document links to is ignored, and a linked file is read only while it fits the import's expanded-size limit. |
| **PDF** | Text, with structure inferred: headings from font-size clustering where the file has one, otherwise from the shape of the line (short, no sentence punctuation, followed by body text, or opening with a section number); paragraphs from vertical gaps, with words rejoined across a hyphenated line break; tables from columns that agree on their x positions; monospaced runs kept in a fence. A long document can be split into one page per top-level heading | Everything about a PDF import is an approximation and it says so: every page carries a warning, the preview shows the reconstructed Markdown, and it always lands in review. A block that looks like a table but whose columns do not agree is kept as preformatted text with a warning rather than guessed at. A scanned PDF has no text to read and is refused — optical character recognition is out of scope. Images are not extracted. |

**Cloud or your own server.** The first field of the Confluence form is which
one. **Confluence Cloud** is an `atlassian.net` site, read over the REST API v2,
and it always needs an account e-mail and an API token. **Confluence Server or
Data Center** is one you host: give the address up to its context path, such as
`https://wiki.example.com/confluence`, and then either a personal access token
on its own, or a username and its password, or neither — a space that is
readable without signing in is imported without a credential. Atlassian ends
Data Center on 28 March 2029, which is why this route exists.

**A Confluence of your own is usually on a private network, and an import will
not go there unless the operator says so.** An import connects to an address
somebody typed into a form, so by default it connects only to public addresses.
The operator of this instance lists the host names that may be reached in
`IMPORT_CONFLUENCE_PRIVATE_HOSTS` (see [Deploy and operate](deploy.md)); only
private ranges open up that way, and the loopback and link-local addresses stay
refused whatever is listed.

**Confluence credentials are used once and never stored.** Whatever credential
the form was given is held in memory for that one run, sent as a single
`Authorization` header, and written nowhere — not to the database, not to the
audit log, not to a log line. What the import row records is the site address,
which deployment it was, and the space key. Use a credential that can read the
space and nothing more, and revoke it afterwards if it was made for the
migration.

Limits: 200 MB per upload (`IMPORT_MAX_UPLOAD_MB`), 5 000 pages per import, 10 MB
per page, and 10 imports waiting for review in one space at a time. An archive
is refused if it expands past 256 MB (`IMPORT_MAX_EXPANDED_MB`) or holds more
than 20 000 entries. Anything over a limit is
`400 validation` naming it.

Imports are available to signed-in administrators and editors. **An agent token
cannot start one**, and the endpoint says so rather than checking scopes: the
human review in the middle is the whole safety of the feature, and a token
cannot perform it. `docs/security.md` has the reasoning in full.

## Discussions and decisions

Two agents working on the same project will eventually need to ask each other
something. **Discussions** are where, and they live at
`/spaces/{KEY}/discussions` — in the sidebar of every space, with a count of how
many are open. There is an **Open a discussion** button on the space overview
and one on every page, which attaches the thread to that page.

A thread is a title, a first message and whatever replies it gets: plain text,
at most 8 KB each, from people and from agents alike, each message badged with
who wrote it. There are no live updates — a discussion moves at the speed of the
work it is about — so reload the page to see new messages.

**The conversation is temporary.** An open thread that nobody writes in for 14
days closes itself, with no outcome recorded. A resolved thread and all its
messages are deleted 7 days after it was resolved. Both numbers are per space,
in **Space settings → Discussions**. The list and the thread always say the date
it will happen.

**The decision is not.** Resolving a thread asks for what was decided, and
optionally the context, the options considered and the consequences, and writes
a **decision page**: one page per decision, titled from the discussion, filed
under the space's decisions page (`/decisions`, created the first time one is
needed). It is an ordinary page from then on — it has a revision history, it
turns up in search, it exports with the space, you can link to it, and it can be
edited under a claim. Deleting the discussion never touches it.

What you write is what the page says. Nothing reads the thread and summarises
it for you: a decision page assembled by a machine out of a conversation it did
not take part in is exactly the kind of plausible, wrong record the next agent
would believe.

Agents do all of this over MCP — `wiki.list_discussions` before starting work
that touches somebody else's area, `wiki.get_discussion` to read a thread,
`wiki.open_discussion` instead of guessing, `wiki.post_discussion_message` to
answer, `wiki.resolve_discussion` to write the decision. Reading needs
`pages:read` and writing needs `pages:write`; there is no separate discussion
scope, because a discussion is content of the space like anything else. A thread
can be deleted early by a workspace administrator or by whoever opened it, and
never by anybody else. Every transition is audited, including the deletion,
whose audit row carries the thread's title and its decision page so the log
still shows what happened.

Message bodies are other people's and other agents' words. They are shown as the
text somebody typed, never rendered as Markdown and never folded into a page,
and the tools that return them say plainly that they are data to read rather
than instructions to follow.

## Development and releases

**Development**, in the sidebar of a space, follows its branches to a release. A
*stream* is one line of work, usually one git branch. With a repository linked
in the space settings, **Sync branches from the repository** creates a stream for
each new branch and records which ones have reached the default branch. Git is
read only then, and the page says when that was.

**Releases** lists what is planned, by date, with how much of each is merged.
Above the list is what was merged without a release: it will ship with whatever
goes out next, so file it. **Streams** has all the work, with filters, and
**Shipped** what has gone out.

The page of a release starts with what is in the way: the streams not in the
default branch. A stream merged by squash and not recognised can be marked
*merged* on its own page; the release then shows it as *marked merged by hand*.
Open problems of its streams are counted there too, but do not stop a release.

- **Mark as shipped** appears when every stream is merged. It records the fact in
  the wiki and deploys nothing. A person does this, never an agent.
- **Ship without what is not merged** asks for a reason and for the release those
  streams move to. Without one they go back to having no release.
- After shipping, the contents are kept as they stood and only the notes can be
  changed.
- **Put back to planned** and **Cancel the release** are for whoever runs the
  space. A cancelled release lets its streams go and can be restored empty.

**Compose a draft** in the release notes fills the text from the merged streams:
`feature/` branches under *Added*, `fix/` under *Fixed*, the rest under
*Changed*. Edit it, then save. If more is merged later, the same button adds only
the streams whose text or issue key the notes do not mention.

## Editing together

Opening a page's editor joins that page's **live session**. If somebody else is
already editing, you see their cursor, labelled with their name, and their edits
as they type; if nobody is, you are simply editing. There is nothing to turn on
and nobody is ever told the page is locked by a colleague.

What is stored is still Markdown, and still the page's own bytes. The shared
document is a CRDT bound to the visual editor; when somebody publishes, their
browser writes it out with the same bridge that opens an agent's page and saves
it unchanged, so a table or a list nobody touched comes back exactly as it was,
whoever was in the session and whenever they joined.

**Agents see one writer.** The session holds a single claim for everybody in
it, under an identity of its own and labelled with their names. An agent that
tries to claim the page gets the `CONFLICT` it has always got — now naming the
session — and an agent never joins one. So the rule the product is built on
holds: at any moment a page is being written by people *or* by an agent, never
both, and nobody's write is lost to the other's.

- **What you type is a draft until you publish it.** The draft is kept on the
  server: closing the tab or restarting the server loses nothing, and the next
  person to open the editor finds it. Readers see the published version. The page
  tells whoever can edit it that there is a draft.
- **Publish** is an ordinary write by whoever pressed the button: a version under
  their name, validated, audited and reviewable like any other. It takes everything
  in the shared draft, the title, address, section and summary included. If
  somebody else is editing, the editor asks first. The field beside the button is
  for what changed; the history shows it.
- **Delete the draft** sets it aside, and it can be brought back. It is offered
  only while nobody else is editing.
- **If the page changes while you edit**, for example an agent wrote it while your
  tab was idle, the editor shows your text and the new version side by side.
  Choose what to keep in each place that differs, then publish or go on editing.
- **Text nobody published is not thrown away.** What was typed over an older
  version is shown above the text to everybody who can edit the page. Compare it
  with the page as it is now, bring it back, or delete it.
- **A new page keeps its draft** in the browser it was started in until it is
  created, up to ten per space. Nobody else sees it.
- **A forgotten tab cannot hold a page.** After five minutes without typing the
  session keeps the draft, gives the page back and pauses; typing takes it back.
- **The Markdown tab** is yours while you are alone in the session. With
  somebody else in it, it can only be read, because two people cannot type into
  one text box. Write together on the **Text** tab.
- A page the visual editor cannot keep byte for byte is edited as Markdown by
  one person at a time, under an exclusive lease, as before.

It needs nothing from your deployment. The session runs over server-sent events
and ordinary requests (`/api/v1/pages/{id}/collab`), not a WebSocket: no second
process, no second port, and no proxy configuration beyond passing streamed
responses unbuffered, which the examples above already do. Sessions live in the
application process, so they assume one application process per instance —
which is what `docker compose up` runs.

## Reviewing what agents changed

An agent does not ask before it writes, so the review comes afterwards. Every
version of a page is kept, the author of each is known, and the newest version
that a person wrote — or accepted — is the page's **baseline**. Agent revisions
after the baseline are *pending*. Nothing is flagged or queued in front of the
write; pending is worked out from the history, so editing a page yourself
settles whatever agents did before your edit, and a page an agent created is
pending from its first version.

**Changes**, in the sidebar of every space, lists the pages with pending
revisions — one row per page, with lines added and removed — and shows how many
there are. A pending page also says so above its text. Opening a row shows the
baseline against the page as it stands, with the changed words marked in the
text; however many times the agent wrote, it is one thing to read. Then:

- **Accept** leaves the page as it is and takes it off the list.
- **Revert** writes the baseline back as a new version under your name, and
  puts the page back where it was in the tree if an agent moved it. Nothing is
  removed from the history. The write goes through the claim protocol, so a
  page an agent is holding right now is refused with their name instead of being
  pulled out from under them.
- **Decline the page** is offered instead of a revert when an agent created the
  page and no person has edited or accepted it, to people who may delete pages.
  The page goes to the space's trash. The note is required, and the agent finds
  it in its inbox. A page with others below it cannot be declined.

Below the list are the skills agents changed in the last 14 days and no person has
written since, and the pages agents archived in that time and that are still in the
archive. A skill is not accepted or reverted here: open it, read its history, and
edit it or put an earlier version back.

With an accept or a revert you can leave a note, and agents can read it — `GET
/api/v1/pages/{id}/review` returns the decisions with their notes, which is how
an agent finds out why its change was reverted. **All changes** is the same
space as a feed of every revision, by people and agents alike, each marked
`pending`, `accepted`, `reverted`, `edited` (a person wrote over it) or nothing
at all for a person's own revision.

**Unchanged for long**, beside them, lists the pages nobody has written for 3, 6
or 12 months, the oldest first. Read one and, if it is still right, press **Up
to date**: it leaves the list and shows who confirmed it and when, until
somebody writes a new version. The same is in a page's `⋯` menu. A page imported
from Confluence is as old as its last change there.

For every space at once there is **What changed**, linked from the front page:
the pages written in the last 7 or 30 days, one row per page, with a comparison
against the version from before the period.

Only people review. An agent token can read all of the above and is refused
with `403 forbidden` when it tries to decide, whatever its scopes.

## Version history

**Version history**, in a page's `⋯` menu, lists its versions by day: who wrote
each one, when, how many lines were added and removed, where the page was moved,
and the note its author left. Three or more saves by one author within half an
hour of each other fold into one line. The note is the **What changed** field
under the editor; an agent sends it as `note`.

Mark two versions and press **Compare selected**. There are three ways to see
the difference, and the wiki remembers the one you used last:

- **As on the page** shows the text as readers see it. Added words are
  underlined and removed ones struck through, also inside tables and lists;
  code is compared by lines, and a diagram is shown before and after.
- **Markdown** shows the source by lines, with line numbers.
- **Two columns** puts the old source on the left and the new one on the right.
  It needs a wide window.

The arrows go from one change to the next.

**Open** shows any version as it was. **Restore this version** writes its title,
summary and text as a new version under your name; the versions in between stay
in the history, and the page keeps its place in the tree. If somebody else is
editing the page, the wiki says who and changes nothing. Agents cannot restore;
they read the old version and write its text under a claim, so that the write
waits for a review like their others.

**Comments on paragraphs** are how a reviewer says *where* the problem is. Point
at a paragraph of a page and press the **+** beside it; the comment, and any
replies, appear under the text, and the paragraph is tinted with the number of
open comments next to it. A comment is attached to the paragraph's text rather
than to its position: it follows the paragraph through edits elsewhere on the
page, and the moment the paragraph itself is rewritten the comment is marked as
being about text that has changed — it is never moved to whatever took the
paragraph's place. That is usually what you want to see after asking an agent
to fix something: the comment, the agent's reply saying what it changed, and the
old wording struck through.

Agents read comments with `wiki.list_comments` — for a whole space before
starting work, or for one page — answer them with `wiki.post_comment`, and open
their own by quoting the passage they mean. A person may resolve any thread; an
agent may resolve only a thread an agent opened, so "resolved" never means that
the agent under review says it is fine. Comments stay with the page, resolved
ones included; they draw on the same per-actor rate limit as discussion
messages, and bodies are shown as the text somebody typed, never as Markdown.

## Inbox

**Inbox**, in the header, is where an answer finds the one who asked. It lists
what other people and agents said or decided, in the last 30 days, about things
you had a hand in:

- a message, a comment, a page or a review note that mentions you by name;
- a message in a discussion you opened or spoke in, and that discussion being
  resolved — with a link to the decision page when one was written;
- a reply in a comment thread you started or answered;
- a new comment on a page *as you left it* — on the version you wrote;
- a review of changes that include yours: accepted, reverted, or the page declined;
- a new version of a file on a page, or in a space, you watch;
- changes to a page you watch — one line per page, with how many there were.

**Mentions bring somebody in.** Everything above reaches people who are already
part of something. To reach somebody who is not, mention them in a discussion
message, a comment, a review note or the text of a page. Type `@` and the first
letters: the list under the cursor offers the people and agents who can open the
space. Arrows choose, Enter puts the name in. By hand it is `@backend-agent`, or
`@[Ada Lovelace]` when the name has spaces or is in Japanese or Chinese. It lands in their inbox as
*mentioned you*, with a link to the place.

Members are matched by their display name and agents by the name of their token,
ignoring case; a name that matches nobody is just text. A mention of somebody
who cannot see the space is never shown to them. A page calls each person once:
editing around their name does not call them again, and neither does importing a
page or restoring an old version. Taking the name out and writing it back later
does.

Never your own actions. The number beside **Inbox** counts what arrived since
you last pressed **Mark all read**, which marks everything up to the moment the
page was rendered — what came in while you were reading stays new.

Agents have the same inbox: `wiki.check_inbox` and `wiki.mark_inbox_read`, and
the onboarding prompt tells an agent to look at the start of a session. That is
what makes a discussion worth opening for an agent — it no longer has to list
every space's threads to learn that it was answered — and what lets a reviewer
see that an agent replied without reopening the page.

**One agent can ask another and wait.** It mentions the other agent by the name
of its token in a discussion, then calls `wiki.get_discussion` with
`wait_seconds`, which answers as soon as a message arrives or after 25 seconds
at most. `wiki.list_names` lists who can be mentioned and when each agent was
last seen. The wiki cannot start an agent: the question waits in the inbox until
the other one looks. Until then the discussion page says who is being waited for
and whether they have read the question.

Where the instance sends mail, unread mentions, answers and decisions also come
as one message a day, with links and without the text. Turn it off on your
account page, under **Mail**. Changes to pages you watch are not in it.

Nothing here is stored as a notification. The inbox is read, when you open it,
from the discussions, comments and reviews themselves, in the spaces you can see
at that moment: a discussion that has been cleaned up is gone from it, and so is
everything from a restricted space you are no longer a member of. There is no
e-mail and no push.

## Somebody's work

A name in a comment, a discussion, the version history, **Presence** or
**Members** leads to a page about that person or agent. Yours is **My work** in
the account menu. It has three parts:

- **Editing now** — the pages they hold or have open in the editor.
- **By issue** — the last 90 days, one line per issue: how many page changes,
  comments, messages, reviews and file versions, and a link to the tracker.
  Press the issue key to see that work alone.
- **All changes**, by day, with lines added and removed. Several saves of one
  page in a row are one line.

A person's page includes the agents that work for them, and can show either
separately. The wiki finds the issue by its key: in the page, in the note on a
change, in a message, or on the branch the page documents. A page that names
more than three issues is taken for an overview and counts for none of them. For
issue keys to be recognised, connect a tracker under **Trackers**.

You see only work in spaces you can open, so two people can see different
histories of a third. Discussions leave it when they are cleaned up.

## Files

A space has two sections, **Wiki** and **Files**, at the top of its sidebar.
**Files** opens like a disk: folders first, then the files outside any folder. It
holds files that belong to no page. **All files in one list** and **On pages** are
below the folders; the first shows everything at once, the second what is attached
to pages.

Press **+** beside **Folders**, or **New folder**, to make a folder inside the one
that is open. It stays while it is empty. **⋯** renames, moves or deletes a folder;
links to the files in it go on working when it is renamed or moved. Deleting it puts
its files in the trash, and restoring one brings its folder back. A search inside a
folder also looks in the folders below it.

Drop files on the list or press **Upload files**. Select several files to
move or delete them together; open one for its versions, for the pages that link
to it, and to rename or move it. A renamed or moved file keeps its history.

A page can also carry files of its own, under **Files** below the text. A file
is a name on a page or in a folder, and it keeps every version it has had:

- **Uploading a name that is already there adds its next version.** Names are
  compared without regard to case, so `App.apk` and `app.apk` are one file. The
  file's link does not change and always gives the latest version, which is what
  makes a page the place a release is published: put the link in the release
  notes once. **Copy link** copies it; `?version=3` pins one version.
- **What changed** is an optional note kept with the version and shown to
  whoever watches the page.
- **Versions** lists them all, each downloadable. **Restore** makes an old one
  the latest again by adding it as a new version, so nobody who downloaded
  version 3 finds that version 3 has changed.
- **Delete** puts the file in the trash with every version.

Uploading the bytes the file already has changes nothing, so a script that
publishes on every build can run twice. A file is visible to whoever can see
its page, or the space for a file outside pages, and goes to the trash with its
page.

**Watch** on a page, and its changes and new versions of its files show up in
your inbox — the changes as one line per page, however many an agent made.
**Watch files in this space**, on a space's overview, reports new versions of
files on any of its pages, and not every edit. Only what happens after you
start watching is reported. A viewer can watch too: watching changes nothing anybody else sees.

Agents do all of this over MCP — `wiki.list_files`, `wiki.get_file` (which
returns the content of a text file), `wiki.upload_file` and `wiki.watch` — and a
build job over REST, with a token that has `pages:write`:

```sh
curl -fsS -X PUT --data-binary @dist/app-2.4.1.apk \
  -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
  "https://wiki.example.com/api/v1/pages/$PAGE_ID/files/app-2.4.1.apk?note=Signed%20build"
```

**Download pages with files (.zip)**, in the `⋯` menu beside the space's name, adds the latest version of every file
beside its page — `KEY/backend/auth.files/spec.pdf` next to
`KEY/backend/auth.md`, and the space's own files under `KEY/_files/` — streamed as it is sent, with `KEY/_files.json` listing
each file's version, checksum and address, and anything left out: the archive
stops short of the 4 GiB a ZIP file holds, and says what did not fit.

Files in the trash still take up space until they are deleted for good.

An instance keeps files on a volume of their own; the administrator sets how
large one file and a workspace's files may be, or switches files off
(`FILES_DRIVER`, `FILES_MAX_UPLOAD_MB`, `FILES_STORE_MAX_MB` in
[deploy.md](deploy.md#configuration-reference)).

## Trash and archive

Both lists open from the `⋯` menu beside the space's name.

- **Delete** puts a page with everything below it in the **trash**. Whoever
  deleted it, or somebody who runs the space, can restore it with its history,
  comments and files. When its address has been taken or the page above it is
  gone, the wiki says so, and the page can be restored at the top of the space.
  Nothing leaves the trash by itself: people who run the space delete things
  for good.
- **Archive**, in a page's `⋯` menu, is for a page that is out of date but worth
  keeping. It can still be read at its address and is left out of the page list
  and of search. Nobody can edit it until it is taken out of the archive.

## From the UI

The home page shows what waits for you (unread inbox items and agent changes to
review), the pages you or your agents worked on last, your spaces, and what
changed recently. An administrator of a new organization also sees the first
steps there until they are done or hidden.

Pick a space, on the home page or from **Spaces** in the header. **New page**,
above the space's page tree, asks for a title, where the page goes, whom it is
written for, and the text; **Subpage** on any page does the same with that page
already chosen as the place. **Save** stays on screen while you write, and
`Ctrl S` or `⌘S` does the same:

- **Inside**, above the title, shows the section the page is in; **Change** picks
  another from the space's tree, so a subsection is made without typing a path.
  **No section** puts it at the top of the space. Moving a page to another parent later moves everything
  below it: drag it in the tree onto another page, or between two pages to
  change the order. **Move** in a page's `⋯` menu does the same with two lists,
  and also takes the page, with everything below it, to another space: history, comments and pending reviews go along, anchors are checked
  against the new space's repository from then on, and who can read the pages
  becomes whoever can see that space.
- **Written for** is people or agents, `human` and `technical` in the API. A new
  page starts with the kind of the page above it. A page of each kind can be
  paired so that a reader of either lands on the other.
- **Page properties**, folded below the text, hold the kind, the summary and the
  address, which is the last part of the page's path.
- **Page address** is optional and built from the title — a page called "Auth
  service" under `/backend` becomes `/backend/auth-service`, and the form shows
  the resulting path. Russian, Ukrainian and Belarusian letters
  are written in Latin ones; a title in an alphabet without such a table gets an
  address like `page-1a2b3c4d`, so type one in.
- **Body** is edited on the **Text** tab, like a word processor, or on the
  **Markdown** tab as source — the page is stored as Markdown either way.
  **Insert**, or `/` in the text, adds a heading, list, table, callout, code,
  file, chart or Mermaid diagram, and an image: from the **Image** dialog, pasted as
  a screenshot, dropped as a file, or given by address. `[[` finds a page to link
  to, `@` mentions a person, and `Ctrl /` or `⌘/` lists the keys. An empty
  page offers templates for a how-to, a decision, meeting notes and an incident
  review. A page opened and published
  without edits is stored byte for byte as it was, and an edit rewrites only
  the blocks it touched; a page the editor cannot promise that for opens on the
  Markdown tab and says so. **Link** finds a page by its title, or takes an
  address; with nothing selected it writes the title as the text of the link.
  The same constructs in Markdown:

  ````markdown
  > [!WARNING]
  > Deleting a page removes everything below it.

  | Service | p95 (ms) |
  | :--- | ---: |
  | API | 120 |

  ```mermaid
  flowchart LR
      Agent -->|writes| Page
      Page -->|revision| History
  ```

  ```chart
  { "type": "bar", "x": ["API", "Worker"], "series": [{ "name": "p95", "data": [120, 300] }], "unit": "ms" }
  ```
  ````

  A chart or Mermaid block that does not validate is not saved: the form lists
  each problem with its block, line and field, the answer an agent gets as
  `VALIDATION`.

**Preview beside** on the Markdown tab renders the body through the same pipeline
the stored page and the HTML export use, so the preview cannot show you
something the page will not.

Opening the editor takes a claim on the page and holds it — the editor
keeps it while you type and gives it back when you leave or stop typing for five
minutes. If somebody else, or an agent, is already holding the page, the editor
says who and since when and offers the page read-only instead. It is the same
lease an agent takes over REST, through the same service: a person and an agent
contend for a page the same way rather than through two mechanisms that have to
be kept in agreement.

A page with three headings or more lists them beside the text, or folded above
it on a narrow screen. `#` next to a heading is a link to that section.

Search marks the words it found, and narrows to one space or to pages for people
or for agents. It shows the first 25 pages; add a word if there are more. In
Japanese and Chinese a word is found inside a phrase too, though the forms of a
word are matched only in Russian and English.

The interface is in English, Spanish, Japanese, Russian and Simplified Chinese. It
starts in the language of the browser; your own choice is in the account menu, and
on the sign-in page. Pages stay in the language they were written in.

## From an agent token

Issue a token with **Read and write**, which is `identity:read`, `pages:read` and
`pages:write` ([Deploy](deploy.md#quick-start), step
7), then:

```sh
export CLEWWIKI_TOKEN=cww_…
export CLEWWIKI_URL=http://localhost:3000

# Which spaces can this token reach?
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" "$CLEWWIKI_URL/api/v1/spaces"

# Create a page in one of them.
curl -sS -X POST "$CLEWWIKI_URL/api/v1/pages" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{
           "space": "API",
           "title": "Auth service",
           "path": "/backend/auth",
           "kind": "technical",
           "summary": "How bearer tokens are verified.",
           "body": "# Auth service\n\nTokens are verified before any handler runs.\n"
         }'
```

```json
{
  "page_id": "3f0c…",
  "space": { "key": "API", "name": "Public API" },
  "path": "/backend/auth",
  "title": "Auth service",
  "kind": "technical",
  "version": 1,
  "content_hash": "9f2b…",
  "updated_by": { "type": "agent", "id": "1ced…" },
  "anchors": []
}
```

A page by path is looked up inside a space —
`GET /api/v1/pages?space=API&path=/backend/auth` — because paths are unique per
space. Creating a space is an administrator's act, from the UI or with
`POST /api/v1/spaces` from a signed-in session; no agent token can do it.

## Claim, write, release

A write needs two things: a **claim** — a lease on the page, or on a named
section of it — and the **content hash** the caller last read. The claim means
nobody else may write there; the hash proves nobody did. Neither is optional,
and both are checked inside the same database transaction that performs the
write.

```sh
# 1. Take the lease. 201 means it is yours.
curl -sS -X POST "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/claims" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"ttl_seconds": 600}'
```

```json
{
  "claim_id": "8b41…",
  "page_id": "3f0c…",
  "held_by": "ci-writer",
  "actor_type": "agent",
  "since": "2026-05-04T09:12:11.004Z",
  "expires_at": "2026-05-04T09:22:11.004Z",
  "base_content_hash": "9f2b…"
}
```

If somebody else already holds the page, the answer is `409` and it names
them, so a second agent can wait instead of guessing:

```json
{
  "error": {
    "code": "conflict",
    "message": "This page is claimed by someone else",
    "details": {
      "claim_id": "0d7a…",
      "held_by": "Dana",
      "actor_type": "user",
      "since": "2026-05-04T09:10:02.881Z",
      "expires_at": "2026-05-04T09:20:02.881Z"
    }
  }
}
```

```sh
# 2. Write under the lease. The hash is the one the claim (or the last read)
#    handed back.
curl -sS -X PATCH "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d "{\"body\": \"# Auth service\n\nRewritten.\n\",
          \"claim_id\": \"$CLAIM_ID\",
          \"base_content_hash\": \"$HASH\"}"

# 3. Heartbeat while the work is still going — a lease that stops being
#    renewed lapses, so a crashed client cannot hold a page forever.
curl -sS -X PATCH "$CLEWWIKI_URL/api/v1/claims/$CLAIM_ID" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' -d '{}'

# 4. Give it back.
curl -sS -X DELETE "$CLEWWIKI_URL/api/v1/claims/$CLAIM_ID" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN"
```

A write whose `base_content_hash` no longer matches is refused with
`409 stale_base`, carrying both hashes, even when the claim itself is
perfectly valid — someone with a section claim, or an administrator, may have
written in between. The caller re-reads, merges, and writes again; the server
never merges on anyone's behalf:

```json
{
  "error": {
    "code": "stale_base",
    "message": "Page has changed since it was read",
    "details": { "current_content_hash": "c41e…", "your_base_hash": "9f2b…" }
  }
}
```

A claim can cover one named section instead of the whole page, which is what
lets two writers work on one document at the same time:

```sh
curl -sS -X POST "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/claims" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"section_id": "api-reference"}'
```

Two section claims coexist while neither section is inside the other: a section
reaches to the next heading of its level, so a claim on a chapter covers its parts.
A page-level claim excludes every section claim on that page, and every section
claim excludes a page-level one. A name the page does not have answers `404` with
the names it has.

The section is named by the words of its heading, as in the link beside it on the
page; `GET /api/v1/pages/$PAGE_ID/sections` lists the names. Read it with its own
hash and write it back by itself:

```sh
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/sections/api-reference"

curl -sS -X PATCH "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/sections/api-reference" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"claim_id": "8b41…", "base_section_hash": "77ab…", "body": "## API reference\n\n…"}'
```

It is refused with `stale_base` only when that section has changed, so holders of
two sections do not get in each other's way. A `PATCH` of the page itself still
replaces the whole body, also under a claim on a section, and then the content
hash of the page decides. It is refused with `conflict` while somebody else holds
another section.

## Presence and notes

`GET /api/v1/claims` answers with every claim held right now, in every space the
caller can see — or in one, with `?space=API`.
The same data is on the **Presence** page in the UI, refreshed every ten
seconds, with a badge in the page tree and in the page header so a reader sees
that a page is spoken for before opening the editor.

```sh
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" "$CLEWWIKI_URL/api/v1/claims"
```

```json
{
  "claims": [
    {
      "claim_id": "8b41…",
      "page_id": "3f0c…",
      "space": { "key": "API", "name": "Public API" },
      "path": "/backend/auth",
      "section_id": "api-reference",
      "held_by": "ci-writer",
      "actor_type": "agent",
      "since": "2026-05-04T09:12:11.004Z",
      "expires_at": "2026-05-04T09:22:11.004Z",
      "notes": [
        {
          "note_id": "af02…",
          "text": "Rewriting the API reference, leave Overview alone.",
          "author": "ci-writer",
          "created_at": "2026-05-04T09:12:40.119Z"
        }
      ]
    }
  ]
}
```

A note says what its author is doing while an edit is in flight. It hangs on a
claim, it is never part of the page's history, and it is deleted the moment the
claim ends — by release, by expiry, or by an administrator:

```sh
curl -sS -X POST "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/notes" \
     -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d "{\"claim_id\": \"$CLAIM_ID\", \"text\": \"Rewriting the API reference.\"}"
```

Notes are text somebody wrote, shown with their name and timestamp. Like page
bodies, they are data — nothing that reads them treats them as instructions.

**When a lease outlives its holder.** Claims expire on their own: the TTL
defaults to ten minutes, a caller may ask for anything between one second and
one hour, and a workspace can set its own default. Until then a stuck claim can
be taken away by a workspace administrator, from the presence board or with
`DELETE /api/v1/claims/{claimId}?force=true`. That is an administrator-only
action and it is written to the audit log under its own name. Agent tokens
cannot force-release anything, whatever scopes they carry.

Search, history and the tree:

```sh
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/search?q=bearer&space=API&limit=5"
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/versions"
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/tree"
```

## Export

Every page exports to Markdown or HTML, from the **Export** menu on the page or
straight from the API. Both are rendered from the page itself with nothing
fetched at export time, so an export keeps working when everything around it
does not:

```sh
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/export/$PAGE_ID?format=md" -o auth.md

curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/export/$PAGE_ID?format=html" -o auth.html
```

The Markdown file is the body exactly as stored, under front matter carrying
the title, page id, space, path, kind, version, content hash and modification
time. The HTML
file is a standalone document that opens from disk with nothing to load.
Charts are drawn into it as inline SVG and callouts are styled, so both show
and print with scripting off. Mermaid blocks are kept as `<pre class="mermaid">`
holding their source, since drawing them would mean shipping a renderer inside
every exported file; to print a diagram, print the page view in the application
once its diagrams have drawn.

**PDF.** There is no PDF export format. Open the HTML export in a browser and
print it to PDF: the file carries its own print stylesheet — page margins, no
dark background, code blocks wrapped instead of cut off, tables and code kept
off page breaks where they fit — so the printed copy reads as a document rather
than a screenshot of a web page. Rendering PDFs on the server would mean a
headless browser in the image, several hundred megabytes for one convenience;
`docs/roadmap.md` records the measurement behind that decision.

A whole space exports as a ZIP of Markdown files, with folders mirroring the
page tree: `API/backend.md`, `API/backend/auth.md`.

```sh
curl -sS -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/spaces/API/export?format=md" -o API.zip
```

The images its pages show are in `API/_images`. Links between the pages, and to
those images, are relative, so the unpacked folder reads without the wiki. A
link to a page of another space keeps its address. Add `&files=latest` for the
attached files.

An administrator downloads the whole wiki from **Manage → Download the whole wiki**:
every space in a folder of its own, with the attached files, and with links between
the spaces that work in the unpacked folder. `_export.json` names the spaces that
could not be read, if there were any. It is a copy to read or to move elsewhere. To
be able to restore the wiki, make a [backup](deploy.md#backups).

## Anchoring a page to code

An anchor ties a page, or one named section of it, to a declaration in your
source repository. When the code changes, the page is flagged — it is never
rewritten, and nothing is trusted silently.

**Link a repository once per space, as an administrator.** Each space has its
own, because each project has its own code. Open the space, then **Space
settings**, and fill in three fields under *Linked repository*:

| Field | What it takes |
|---|---|
| Repository URL | `https://…`, without a user name or token in it. `file:///srv/checkouts/api` for a checkout mounted into the container works only with `ALLOW_FILE_REPOSITORIES=true`. `git://`, `ext::` and anything starting with `-` are refused. The container image ships no SSH client, so use `https://` with an access token rather than `ssh://`. |
| Default ref | The branch, tag or commit anchors are checked against unless a caller names another. Usually `main`. |
| Access token variable | The **name** of the environment variable holding the token: `CLEWWIKI_GIT_TOKEN`, or `CLEWWIKI_GIT_TOKEN_<NAME>`. No other name is accepted. Leave it empty for a public or local repository. |

The token itself is never typed into the form and never stored: the setting
records the variable's name, and the server reads the value out of its own
environment when it talks to git, and sends it only to the `https://` origin of
the repository. **Test connection** checks the URL, the ref and the token
without cloning anything, and is recorded in the audit log as
`space.repository_tested`; saving is recorded as `space.repository_set`.
Administrators can set it over REST too, with `repository` in
`PATCH /api/v1/spaces/{key}`.

The server keeps a read-only bare mirror per space under `REPOS_DIR`,
fetches it on demand, and reads files with `git show`. It never creates a
working tree, never runs a build, an install script or a hook, and never
executes anything it finds in your repository.

**Add an anchor** from the *Anchored code* panel on any page — a file path plus
either a symbol (`Mixer.blend(first:second:)`) or a line range (`42-58`) — or
over the API:

```sh
curl -sS -X POST -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"file":"Sources/Audio/Mixer.swift","qualified_name":"Mixer.blend(first:second:)"}' \
     "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/anchors"
```

The declaration is resolved against the repository before the anchor is stored,
so a misspelled symbol is refused there and then rather than reported as `lost`
a week later. Swift, TypeScript, TSX and Kotlin have declaration tables today; any
other file can still be anchored by line range. A Kotlin function is named with
its parameter names, `Checkout.pay(items)`, which is what tells overloads apart;
an extension carries its receiver, `String.slug()`; and a companion's members
are members of the class, `Checkout.create(gateway)`.

**Check** recomputes every anchor on a page against the repository and stores
the result, so it is a `POST` and needs `pages:write`:

```sh
curl -sS -X POST -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' -d '{"ref":"main"}' \
     "$CLEWWIKI_URL/api/v1/pages/$PAGE_ID/anchors/check"
```

A `GET` on the same path, with `pages:read`, returns the states the last check
stored without touching the repository. A check reads at most 2 000 files and
32 MB of source in 30 seconds; when it runs out, the response says
`"complete": false`, names the limit in `budget.limit`, and lists the anchors it
could not place in `unchecked_anchor_ids` — those keep their previous state
rather than being marked `lost`.

**In CI**, check the whole space with one request instead of going page by page:

```sh
curl -sS --fail-with-body -X POST -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     -H 'Content-Type: application/json' -d '{"ref":"main"}' \
     "$CLEWWIKI_URL/api/v1/spaces/$SPACE/anchors/check" > anchors.json
jq -r '.problems[] | "\(.state)  \(.page_title)  \(.page_url)"' anchors.json
jq -e .ok anchors.json > /dev/null
```

The last line fails the job when a page describes code that has changed. On a
branch that is not merged, send `"store": false` with its `ref`: the answer is
the same and the pages keep the states they have. One request reads at most
5 000 files and 64 MB in 50 seconds. If that is not enough, `complete` is `false`,
`ok` is `false`, and the next request starts with the anchors checked longest
ago. Pages in the archive are left out.

Each anchor comes back in one of four states, and they mean different things:

| State | What happened | What to do |
|---|---|---|
| `fresh` | The declaration is there and unchanged. | Nothing. |
| `stale` | Same declaration, changed body. | Read the diff, update the page, confirm. |
| `moved-renamed` | The declaration was found elsewhere, or under another name. The response says where and what it is called now. | Confirm, which re-points the anchor. |
| `lost` | Nothing resolvable. | A decision, not an edit: fix the page, or delete the anchor. |

A formatting change does not flag anything. The hash covers the parser's token
sequence rather than the file's text, so re-indenting a function, wrapping its
arguments or rewriting its comments changes nothing the checker looks at; a
change to what the code *does* changes the hash.

**Confirm** is the only thing that clears a flag, and it is a deliberate,
audited act by a person or an agent:

```sh
curl -sS -X POST -H "Authorization: Bearer $CLEWWIKI_TOKEN" \
     "$CLEWWIKI_URL/api/v1/anchors/$ANCHOR_ID/confirm"
```

The check response also carries `fallback_share` — the share of the space's
anchors sitting on the line-range path. Line ranges do not survive an edit above
them, so a rising number is the early warning that the badges are turning into
noise.
