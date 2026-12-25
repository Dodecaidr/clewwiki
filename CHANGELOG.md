# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog
1.1.0](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-25

A new page editor and a new look, roles for each space and for single people, files
as a section of their own, a readable version history, two-step sign-in, agents
that can ask one another, and an interface in five languages.
It also has security fixes: upgrade even if none of the rest is wanted. Back up
the database first, and read *Upgrading* if the wiki talks to a git server or
issue tracker of your own.

### Upgrading

- **A git server or tracker of your own needs two settings.** Repository and
  tracker tokens now go only to hosts the operator allows. GitHub, GitLab.com,
  Bitbucket, Codeberg, Atlassian Cloud and YouTrack Cloud keep working on an
  instance with one organization. For any other host, and for every token when
  there are several organizations, set `CLEWWIKI_TOKEN_HOSTS`; for a git server
  on a private network, also `GIT_PRIVATE_HOSTS`. Until then branch sync and
  anchor checks report which setting is missing. Pages are not affected.
- **Agent tokens get an owner.** Migration `0024_roles_and_owners` makes the
  administrator who issued a working token its owner, if they still are one.
  Nothing changes on the day of the upgrade. Afterwards such a token stops when
  that person leaves and narrows when they are demoted; another administrator can
  take it over on **Agent tokens**. All other tokens work as before.
- **Take the new `docker-compose.yml` too.** It passes the settings of this release to
  the container; with the old file they have no effect. If `.env` pins
  `CLEWWIKI_VERSION`, change it, or `docker compose pull` fetches the old version
  again. The steps are in
  [Upgrading](https://github.com/Dodecaidr/clewwiki/blob/main/docs/deploy.md#upgrading).
- **Seventeen more migrations.** `0025_search_languages` rebuilds the search index and
  locks the pages table while it does; `0026_revision_details` adds empty columns
  to the version history; `0027_places` adds the trash, the archive, the order of
  pages and files that belong to a space; `0028_people` lets mentions belong to
  pages and reviews; `0029_password_reset_origin` adds one column;
  `0030_two_factor` adds a table and a column for two-step sign-in;
  `0031_skill_files` adds a table for the files of a skill; `0032_releases` adds
  four columns to releases; `0033_custom_roles` adds a table and columns for named
  roles, and changes nobody's rights; `0034_space_folders` adds a table of folders
  and fills it from the files there are; `0035_kept_texts` adds tables for the
  history of skills, unsaved text and the names of people who left;
  `0036_page_links` adds an index over the text of pages, `0037_page_confirmed`
  two columns, `0038_mail_digests` a table for the daily message,
  `0039_space_webhooks` one for the addresses spaces report to,
  `0040_discarded_drafts` a column for drafts that were deleted, and
  `0041_written_at` two columns for the date an imported page had where it came
  from.
- **Mail starts going out once a day** where `SMTP_HOST` is set: a message to
  people with unread mentions, answers or decisions. `MAIL_DIGEST_HOUR=off` keeps
  mail to password links only.
- **Claude Code connected with the command from the wiki?** The old command wrote
  the token itself into Claude Code's settings file. The new one on **Connect an
  agent** writes the name of the variable. To switch, run `claude mcp remove
  clewwiki`, then the new command, and replace the token.
- **Restoring a dump takes an empty database.** The command in the guide used to
  restore over the existing one, which fails after an upgrade that added tables.
  Use the new one in
  [Backups](https://github.com/Dodecaidr/clewwiki/blob/main/docs/deploy.md#backups).
- **Deleting a file no longer frees its space at once.**
  `DELETE /api/v1/files/{fileId}` puts it in the trash; somebody who runs the
  space deletes it for good there.
- **Going back to 0.9.0** on the upgraded database needs one command first,
  `clewwiki pre-rollback`, run in the `web` container. It takes away the rights
  the older version would widen; see
  [Upgrading](https://github.com/Dodecaidr/clewwiki/blob/main/docs/deploy.md#upgrading).

### Added

- **A history for skills.** Every save is kept with its files, shows what it
  changed, and can be put back. Over REST:
  `GET /api/v1/spaces/{key}/skills/{slug}/revisions`.
- **A new page keeps a draft** in the browser until it is created.
- **Search finds files by name**, and when no page has every word it shows pages
  with some of them, with a typo corrected or with the keyboard layout switched,
  and says so. In the API and `wiki.search`: `files` and `partial`.
- **Agents see what nobody has checked.** `unreviewed` on a page and on a search
  result is `true` while an agent's change waits for a person. `extended` on a
  claim tells an agent that another one is working with the same token.
- **A backup script**, `scripts/backup.sh`, for the database and the files, with a
  line for cron.
- The audit log records successful sign-ins and exports of a space.
- **A page for each release**: what is in the way, what is merged, its notes and
  its history. **Development** is now three lists: releases by date, all streams
  with filters, and what has shipped.
- **Shipping keeps a record.** A shipped release holds its contents as they stood
  that day. Shipping without unmerged streams asks for a reason and moves them to
  another release or to none. Whoever runs the space can put a release back to
  planned, or cancel one.
- **Release notes** with a draft made from the streams. The draft can also add
  only what the notes do not mention yet. `PATCH /api/v1/releases/{id}` changes
  them over REST; agents may write notes, not names or dates.
- **Skills are uploaded as a ZIP**, with the files they refer to. Before saving,
  the page lists the lines worth reading, such as programs, download-and-run
  commands and hidden text, and a person confirms them; an agent can save only a
  skill with none. A skill is downloaded the same way, `skills install`
  writes its files too, and `wiki.get_skill` reads one with `file`.
- **Six writing skills come with clewwiki.** They teach an agent to write tasks,
  wiki pages, reports and slides that people understand on the first read, in
  English and Russian. **Skills → Writing skills** adds them to a space, where the
  team can edit them; adding again keeps those edits. The format guide that agents
  read before they write a page now has the main rules too (guide version 2).
- **A readable version history.** Versions are grouped by day with their author,
  the number of lines changed and an optional one-line note, and quick saves in a
  row fold into one line. Pick any two versions to compare, however old.
- **Three ways to compare versions**: as the page looks, with changed words
  marked in the text, tables and lists; as Markdown lines; and in two columns.
  The arrows step from change to change.
- **Any version can be opened and restored**, not only the last one before an
  agent's edits. Restoring writes a new version. Over REST:
  `POST /api/v1/pages/{id}/versions/{version}/restore`, for people only.
- `note` on a page write, in REST and in `wiki.write_page`: one line on what
  changed, shown in the history.
- **Files of a space**, in folders, beside its pages. The new **Files** section
  also lists what is attached to pages, with search, filters, upload by dropping,
  progress, and moving or deleting several at once. Each file has a page with its
  versions and the pages that link to it, where it is renamed and moved.
- **Folders stay while they are empty** and are made, renamed, moved and deleted
  in **Files**. Deleting one puts its files in the trash. Over REST:
  `POST`, `PATCH` and `DELETE /api/v1/spaces/{key}/folders`.
- **A trash.** Deleted pages and files wait there with who deleted them and when.
  Whoever deleted something can restore it; until now only an administrator
  could, and only over REST.
- **An archive for pages**: still readable, out of the page list and of search,
  and closed to edits.
- **Pages are dragged in the tree**, under another page or into another order.
  **Move** does the same from two lists, without a mouse.
- MCP: `wiki.place_page` and `wiki.archive_page`, and `space` with `folder` on
  `wiki.list_files` and `wiki.upload_file`.
- **`@` offers names while you type**, in comments, discussions, review notes and
  both editor tabs: people and agents who can open the space. A mention in a page
  or a review note now reaches the inbox too, and names in any alphabet work
  without brackets. Over REST: `GET /api/v1/mentionable?space=KEY`.
- **An agent can ask another agent and wait for the answer.** `wiki.list_names`
  gives the names and when each agent was last here; `wait_seconds` on
  `wiki.get_discussion` and `wiki.check_inbox` holds the call for up to 25 seconds;
  `called` says who has answered and which agents have seen the question. A
  discussion shows whom it is waiting for. 44 tools.
- **A page about each person and agent**: what they are editing, their work of the
  last 90 days by issue, and all their changes by day. Names in comments,
  discussions, the history and **Members** lead there; yours is **My work**.
- **Forgot your password?** on the sign-in page. With a mail server configured
  (`SMTP_HOST` and `SMTP_FROM`), a link to choose a new one comes by mail; without
  one, the page says whom to ask. `clewwiki reset-password <email>`, run in the
  `web` container, prints such a link when the only administrator is locked out.
- **Two-step sign-in**, for whoever wants it, under **Your account**: a code from an
  authenticator app after the password, ten backup codes, and an option not to ask
  on the same device for 30 days. An administrator can turn it off for somebody
  who lost the phone; `clewwiki disable-2fa <email>` does it on the server.
- **One section of a page can be read and written by itself**, over REST and with
  `outline` and `section` in `wiki.get_page` and `wiki.write_page`. Agents spend
  fewer tokens on long pages, and two of them can work on two sections at once.
- **News of a space in a chat.** A space's settings take the address of an incoming
  webhook in Slack, Mattermost, Rocket.Chat or Discord, or of a program of your
  own, and choose what to report.
- **One message a day about what waits for you**, where the instance sends mail:
  unread mentions, answers and decisions, with links. Each person can turn it off,
  and `MAIL_DIGEST_HOUR` sets the hour.
- **An organization can require the second step** from everybody who signs in with
  a password, on **Members**. Until it is set up, the wiki shows only that screen.
- **Passwords can be switched off** where there is single sign-on:
  `PASSWORD_SIGN_IN=off`.
- **A page tree that folds.** It remembers what was open, filters by title, and
  works from the keyboard. On a phone it opens as a panel.
- `Ctrl K` or `⌘K` opens search from any screen.
- **Roles in a space.** A space's **Settings → Access** says what everybody can
  do there (write, only read, or not see it) and names people who get more or
  less, including somebody who runs that one space. Over REST: `default_role` on
  a space, and `members` with a `role` on `PUT …/members`.
- **Named roles.** On **Members → Named roles** an administrator makes up to ten,
  each based on Reader or Writer: a reader who may comment, a writer who may not
  delete, with or without creating spaces and connecting agents. A change reaches
  everybody who holds the role, and their agents.
- **Two permissions besides the role**, given per person on **Members** and off
  until then: creating spaces, and connecting one's own agents. A token issued by
  somebody who is not an administrator lasts at most 90 days.
- **Agents can create spaces** with the new scope `spaces:create`, when their
  owner may. Such a space is closed to everybody but the owner, who can open it;
  one person's agents have at most five in use. MCP: `wiki.create_space`.
- `can_write` on spaces, and `can_create` in `GET /api/v1/me`, tell an agent
  where it can work before it tries.
- **A page an agent created can be declined** where its changes are reviewed: it
  goes to the trash, and the reason to the agent's inbox. Over REST:
  `decision: "decline"`.
- **Changes** lists the pages agents archived in the last two weeks.
- **Server status**, for instance administrators: the version, what is switched
  on, how much room files and images take against their limits, free disk space,
  and what has failed since the server started.
- **Every link to code in a space can be checked with one request**,
  `POST /api/v1/spaces/{key}/anchors/check`. A CI job reads `ok`; `store: false`
  looks at a branch without changing anything.
- **What changed**, on the front page and in the menu: the pages written in the
  last 7 or 30 days in every space you can see, one row per page, with a link
  that compares the page with how it was before.
- **Unchanged for long**, under a space's Changes: pages nobody has written for
  3, 6 or 12 months. **Up to date** says a page is still right without writing a
  version. The REST API gives the date as `confirmed_at`.
- **An audit log screen** for administrators, under **Manage**: filters by kind of
  event, person or agent, and dates, with a CSV of what they match. Over REST
  `GET /api/v1/audit` takes the same filters, `before` and `format=csv`.
- **The interface speaks Spanish, Japanese and Simplified Chinese**, besides English
  and Russian. Search finds a Japanese or Chinese word inside a phrase, `@name`
  works right after such a character, and comparing versions marks the characters
  that changed.
- **A link to a page is made by its title.** The link dialog finds pages as you
  type and still takes an address.
- **The whole wiki in one archive.** **Manage → Download the whole wiki** gives an
  administrator every space with its images and files, with working links between
  the spaces and a list of what was left out. Over REST: `GET /api/v1/export`.
- **Skills in Changes.** A space's **Changes** lists the skills agents changed that no
  person has written since, and **What changed** the skills everybody changed.
- **Whoever asked to join confirms their address** through a link sent when the
  request is accepted, or from their account page. The daily message goes only to
  confirmed addresses, so until now it never reached them.
- **A link to a deleted page says so**, struck through, before anybody opens it.
- **Linked from** on a page lists the pages that link to it, and deleting a page
  says whose links it would break. Over REST:
  `GET /api/v1/pages/{id}/backlinks`.

### Changed

- **MCP answers and tool descriptions are shorter**, so a connected agent has more
  room for the work itself.
- **The page editor is new.** **Insert** holds everything a page can have, by name:
  tables, images, files, links to pages, people, code, callouts, diagrams and
  charts. Buttons for formatting appear beside selected words. A table has buttons
  at its edges for rows and columns. An image takes a description and a caption.
  A block can be moved with the menu or the keys, duplicated, or turned into
  another kind. There is find and
  replace, and on a phone the tools stand above the keyboard.
- **What you type is a draft until you press Publish.** The editor no longer writes
  a version after a minute of quiet: the draft stays on the server, readers see the
  published version, and the page says that there is a draft. The title, address,
  section and summary are part of the draft. A field beside **Publish** takes a
  note about what changed, and the history shows it.
- **If somebody else changed the page while you were editing**, the editor shows
  both texts side by side, and you choose what to keep in each place that differs.
- **A session nobody types in gives the page back after five minutes**, also when it
  holds a draft, so that agents can write the page.
- **An empty page offers templates**: a how-to, a decision, meeting notes and an
  incident review.
- **For scripts:** a live session's `save` message takes `page_kind`, `parent_id`,
  `segment` and `note`, and there is a new message, `discard`. `autosave: true` is
  refused.
- **The interface is redrawn**, in light and dark: large headings, straight lines,
  and red kept for the page you are on and what needs a decision. On a phone the
  tree, the menus and the tables fit the screen. The typefaces, Inter Tight and
  JetBrains Mono, come with clewwiki, so it looks the same on every computer and
  asks no other site for them.
- **A page shows who changed each part of it.** Every section has the name and
  time of its last change beside it, and a mark on the line along the page: a
  ring for a person, a square for an agent.
- Questions before deleting, releasing or replacing are asked in the page instead
  of in a browser window, and name what will be affected.
- The kinds of a page are called *For people* and *For agents* in the interface.
  The API keeps `human` and `technical`.
- **The archive of a space reads without the wiki**: it carries the images its
  pages show, and links between pages, images and files are relative. Front
  matter has the page's id.
- **Waits for you** on the home page counts what is addressed to you. Changes to
  pages you watch are in the inbox, as before.
- **Unchanged for long** goes by the day a page was last changed in Confluence, not
  by the day it was imported. Pages imported before this version keep the day of
  the import.
- What is wrong with a form is said under the field it is about, and a screen
  reader reads it with the field.
- Comparing two versions of a page is headed by the page's name.
- A comment on a page reaches whoever made the page and whoever watches it, not
  only the author of the version it is on.
- Whoever may edit a page can move it within its space. Taking it to another
  space still needs the right to delete.
- **The home page starts with your work**: what waits for you, the pages you and
  your agents touched last, your spaces, and recent changes. An administrator of
  a new organization sees the first steps. The list of REST endpoints moved to
  the **Guide**.
- A new page takes its kind from the page above it. With no page above, it is for
  people.
- **Agent tokens** are issued as *Read only*, *Read and write*, or right by right,
  in words. The new token has a copy button, and on a phone the list is cards.
- **Pages are easier to read**: lines stop at about 75 characters, a page with
  three headings or more lists them, and every heading has a link.
- **Search** marks the words it found, filters by whom a page is for, and says
  when there are more pages than it shows.
- Revoking a token, taking one over and shipping a release ask first.
- The header is one line. Settings, help and the account are in menus; on a page,
  everything but editing, adding a subpage and watching is behind `⋯`.
- Dates are shown in the reader's time zone instead of the server's.
- *Editor* and *viewer* are called *writer* and *reader* in the interface. The
  API keeps `editor` and `viewer`.
- Somebody who is not an administrator sees only their own tokens.
- A release is marked shipped by a person; an agent token gets `403`. It is
  shipped once: a second attempt answers `409` and the date stays.
- Deleting a skill over REST needs an administrator of the workspace or of the
  space, as in the interface, or a token with `pages:delete`.

### Fixed

- **Coming back to an open editor no longer costs anybody's text.** A browser that
  lost its connection could put its old copy over a version saved meanwhile, or
  double the text of a page that somebody else had opened. It now starts from the
  page as it is, and what was typed in the old copy is shown above the editor.
- **Saving without a connection keeps what was typed.** The form stays open and
  says that the server did not answer, both for a new page and for an edit; before,
  an error page replaced it.
- **A live session in which something was deleted counts as saved after saving.**
  It used to stay unsaved, and its text could later come up as unsaved text.
- **Typing after a link no longer makes the link longer.**
- **A page that takes the server longer than two seconds to draw is refused when it
  is saved**, for example twenty thousand rows of CSV pasted under a list item. One
  saved earlier is shown as plain text.
- **Comparing versions and importing** no longer take long over a very long line, such
  as JSON written without line breaks.
- **Pressing Create again when the server did not answer** opens the page if it was
  made after all, instead of making another.
- **A claim on a section covers the sections inside it.** Two agents could hold a
  chapter and a part of that chapter at once. Claiming a section the page does not
  have answers `404` with the names it has. A claim follows a section its holder
  renames, and ends with a section that is taken out.
- A person removed from the organization is no longer shown as reading or editing,
  and the page they had open is free at once.
- The editor keeps its buttons on the screen with letters twice the usual size.
- Several very heavy pages saved in a row by one person or their agents no longer slow the
  wiki down for the rest: the next save answers `429` and says how long to wait.
- Taking over an agent's token leaves it only the spaces and permissions its owner
  still had.
- **Writing one section by its name** changes that section also when the page has
  two headings alike, and a write of the whole page under a claim on a section is
  refused while somebody else holds another section.
- **The backup script stops** when the web container does not answer. It used to
  finish without the files.
- `clewwiki instance-admin` gives the server to another person, or takes it away.
- Text typed in the editor and not published is no longer deleted when the page
  changes underneath it. It is shown above the editor, to compare with the page,
  bring back or delete.
- Saving a page no longer puts back the title, address or summary that somebody
  else changed while it was open.
- What a removed member wrote keeps their name.
- Live editing works on an instance opened over plain HTTP by its address.
- Opening a page a moment after somebody else no longer leaves the editor on
  *Joining the editing session…*.
- The inbox shows mentions as names, without their Markdown brackets.
- A reader is no longer offered buttons for editing rules and skills.
- The sign-in page no longer shows a second *Sign in* button in the header. It led to the
  page already open, so a click did nothing.
- **Agent tokens**, **Search** and **Who is working** are no longer wider than a phone's
  screen.
- Streams a release shipped without disappeared from every list, because they
  stayed filed under it. They are shown among streams with no release again,
  those of earlier releases included.
- A reset link gives a password to somebody who has only signed in through the
  organization's provider, instead of reporting success and changing nothing.
- Search finds Russian words in any form, and treats *е* and *ё* as one letter.
- Moving a page is part of its history, and reverting an agent's changes moves
  the page back too, unless the old path is taken.
- An automatic save in a live session is recorded under the person who typed
  last and names the others, not under whoever's browser sent it.
- Moving a page to a path that is taken answers `409` instead of `500`.
- The history no longer stops at 200 versions.
- Menus close on a click outside, on Escape and when focus leaves them.
- Signing in returns to the page that asked for it, and somebody already signed
  in is no longer offered *Sign in*.
- A branch nobody has committed to is no longer taken for a merged one. Squash
  and rebase merges are recognised, and new commits on a merged branch put it
  back in progress.
- Repositories with more than 200 branches no longer have the rest marked as
  deleted.
- The file sweep looks at the whole store rather than its first 500 blobs, and
  keeps the bytes of a deleted file for an hour.

### Security

- Tighter rules for page reviews, password reset links, invitations, sign-in attempts,
  repository addresses and the use of the instance's tokens.
- Libraries with published advisories are updated: every critical and high one the
  dependency audit reported is gone.

## [0.9.0] - 2026-10-05

Development: where each branch stands, which release it belongs to, and what
was merged with no release to ship in. Upgrading runs migration
`0023_development`; nothing else needs changing.

### Added

- **Development: branches, releases, and what must not be forgotten.** A new
  *Development* section in every space lists its lines of work — one stream
  per git branch — with the release each is meant to ship in and whether it
  has reached the default branch. *Sync branches from the repository* reads
  the space's linked repository: a stream for every new branch, its last
  commit and how far it is ahead of and behind the default branch, merged
  streams marked merged, deleted branches flagged; branches merged more than
  30 days before they were first seen are left out as history. The overview
  shows each planned release with the streams not merged yet, a highlighted
  list of streams **merged with no release** (also counted on the sidebar
  link), and work in progress no release waits for. A release refuses to be
  marked shipped while any of its streams is not merged, unless shipped
  anyway, which is audited with what was left out. Each stream has a goal, its
  issues with their tracker state, a documentation page under `/development`,
  and **problems** — discussions opened for it, where people and agents work
  out what blocks it; a resolved problem's decision page is written under the
  stream's documentation. REST: `GET /api/v1/spaces/{key}/development`,
  `POST …/streams`, `POST …/streams/sync`, `POST …/releases`,
  `GET|PATCH /api/v1/streams/{id}`, `POST /api/v1/releases/{id}/ship`; a
  discussion takes `stream_id`. MCP: `wiki.development`, `wiki.get_stream`,
  `wiki.update_stream`, and `stream_id` on `wiki.open_discussion` — 40 tools.

### Security

- The dependency audit ignores GHSA-vfj7-8cjw-p6xm (`braces`, denial of
  service through deeply nested patterns). It reaches the repository only
  through the lint toolchain (`eslint-config-next` → `fast-glob` →
  `micromatch`), never the image or the published package, and no fixed
  version exists yet. Revisit when one does.

## [0.8.0] - 2026-10-01

Organizations, requests to join, live presence, spreadsheets and Google
documents in pages, and issue trackers. It also moves to Next.js 16.3.8 for a
critical advisory: upgrade even if none of the rest is wanted.

Upgrading runs migrations `0021_organizations` and `0022_live_presence`. The
first makes the administrators of the organization created at setup the
administrators of the instance; nothing else changes until somebody creates a
second organization. To read issues from YouTrack or Jira, add the tracker
token variables to the `web` service's environment — the shipped
`docker-compose.yml` and `.env.example` show them.

### Added

- **Organizations.** One instance can now hold several, each with its own
  members, spaces, agent tokens, administrators and settings — the data was
  already scoped per workspace, and an organization is a workspace. An
  instance administrator creates one under **Organizations** and becomes its
  first administrator. One account can belong to several and switches between
  them from the menu next to the logo; each has its own entrance at
  `/o/<address>`, which signs in straight into it. An invitation to an address
  that already has an account is accepted with that account. Removing a member
  of two organizations removes them from one and keeps the account. Single
  sign-on with `OIDC_SIGN_UP` still provisions into the organization made at
  setup.
- **Asking to join.** An organization's administrators can open requests under
  **Members**; the sign-in page then offers *Ask to join*, and
  `/o/<address>/register` takes a name, an address, a password and a note.
  Nobody gets in on their own: the account exists but sees only *Waiting for
  approval* until an administrator approves it with a role (the menu shows how
  many are waiting) or rejects it, which deletes an account that belongs
  nowhere else. Five requests an hour per client address. The address is not
  marked verified, so single sign-on never links into such an account.

- **Who is in the wiki now.** *Presence* now lists, above the claims, the
  people who have a page open — reading or editing, and on which page — and
  the agents whose token made requests in the last ten minutes, with the page
  their last request was about. A page shows who else is on it under its
  title. A browser driven by WebDriver automation (Playwright, Selenium,
  Puppeteer) is marked as such: an agent working through a person's session.
  Over REST it is `GET /api/v1/presence`, and `wiki.get_presence` returns it
  as `active_now`. A tab reports itself every 30 seconds while visible and
  drops off two minutes after it stops.
- **Issue trackers: YouTrack, Jira, and any tracker with `KEY-123` keys.** An
  organization's administrators link them under **Trackers**: name, `https://`
  address, project keys and — for YouTrack and Jira — the name of an
  environment variable holding a read token (`CLEWWIKI_TRACKER_TOKEN_*`; the
  value never enters the database). Then issue keys in pages become links to
  the tracker; a page lists the issues it mentions with their summary, status
  and assignee, read in one search per tracker and cached for five minutes;
  the editor's import dialog inserts an issue in full — facts, description,
  comments — by its key, or a table of the issues a YouTrack query or JQL
  finds. Agents get three MCP tools (37 in all): `wiki.my_tasks` — the
  unresolved issues assigned to the person who issued the agent's token,
  found in the tracker by address — `wiki.get_issue` and
  `wiki.search_issues`, over `GET /api/v1/trackers/mine|issues/{key}|search`.
  *Connect an agent* gains a "take your tasks" command. Trackers are read only
  over `https` to public addresses, or to hosts the operator lists in
  `TRACKER_PRIVATE_HOSTS`, through the same guarded transport as Confluence
  imports. Not tried against a live YouTrack or Jira yet: the clients are
  tested against recorded answer shapes.
- **Spreadsheets and Google documents into pages, tables out to Excel.** The
  editor's *Import table or document* takes an Excel workbook (.xlsx) or a
  CSV/TSV file — semicolons as a Russian or German Excel saves them included —
  and inserts its sheets as tables at the cursor, one per sheet under its name;
  or a Google Sheets or Google Docs link shared with anyone who has it. Cells
  come across as shown: a formula's result, a date as a date, hidden sheets
  left out. Nothing is stored until the page is saved. A page with tables
  offers them under *Export* as an .xlsx workbook — a sheet per table, named
  after the heading above it, header row bold and frozen — or a single table
  as CSV. Over REST: `PUT|POST /api/v1/sheets/convert` and
  `GET /api/v1/export/{id}?format=xlsx|csv`. Workbooks are read and written by
  the project's own code, no spreadsheet library; the old binary .xls is not
  read. A Google document is fetched only from Google's own hosts, built from
  the document id, never from the address as given.
- **Theme and width switches** in the header: system, light or dark, and a
  wide or narrow page. Both are remembered per browser in a cookie, so the page
  is drawn right on the first byte. Wide is the default: on a large monitor
  the old column used a third of the screen.
- **Technical / for-people filter** above a space's page tree. Pages of the
  other kind that lead to a match stay, dimmed.
- **Everyday commands** on *Connect an agent*: what to tell a connected agent
  to read the wiki before a task, update it after one, or open a discussion —
  and, for Claude Code, a one-liner that installs them as `/wiki-read` and
  `/wiki-update`.

### Security

- **Next.js 16.3.8.** Next.js before 16.3.6 has a critical remote code
  execution advisory in `next/og` (GHSA-vcvr-r3jv-pc5j). clewwiki does not use
  `next/og`, but the vulnerable code ships in the image; upgrade.

### Fixed

- A long page title in the space sidebar was drawn over the page beside it;
  it is now cut with an ellipsis and shown in full on hover.

## [0.7.0] - 2026-09-24

Files attached to pages, in versions, with watching. Upgrading runs migration
`0020_files`. `docker-compose.yml` gains the `files-data` volume and
`FILES_DRIVER=local`, and `.env.example` the `FILES_` settings, including the
optional `FILES_S3_*` ones for a bucket: take both
over to switch files on. An instance that keeps its older compose file keeps
running with files off — an unset `FILES_DRIVER` means off — and back up the new
volume along with the database once it is on.

### Added

- **Files on pages, in versions.** Any type, under **Files** below a page's
  text. Uploading a name the page already has — in any case — adds its next
  version behind the same link, which always gives the latest; `?version=N`
  pins one. The same bytes again add nothing. **Restore** makes an old version
  the latest by adding it as a new one, so a version never changes once
  somebody has downloaded it. Served only as a download, visible to whoever can
  see the page, gone with the page. Uploads are streamed to disk, up to
  `FILES_MAX_UPLOAD_MB` (512) each and `FILES_STORE_MAX_MB` (20 480) per
  workspace, each distinct content counted once. Downloads honour a byte range.
- **Watching.** **Watch** a page and its changes and new file versions by
  others show up in the inbox — the changes as one `page.updated` item per
  page, however many there were; watch a space and new file versions on any of
  its pages do. Only what happens after the watch began. A viewer may watch.
- **Four MCP tools**, thirty-four in all: `wiki.list_files`, `wiki.get_file`
  (with the content of a text file up to 256 KB), `wiki.upload_file` (up to
  7 MB through the tool; larger files over REST with the same token) and
  `wiki.watch`. `wiki.check_inbox` reports `file.version`.
- **REST.** `PUT`/`GET /api/v1/pages/{id}/files/{name}`,
  `GET /api/v1/pages/{id}/files`, `GET`/`DELETE /api/v1/files/{fileId}`,
  `GET /api/v1/files/{fileId}/content`, `POST /api/v1/files/{fileId}/restore`,
  and `GET`/`POST`/`DELETE /api/v1/watches`. A build job publishes with one
  `curl -X PUT --data-binary`.
- **Confluence attachments come across as files.** With files on, every
  attachment of a page that is not an image the page shows becomes one of the
  page's files, with its earlier versions and the date and comment Confluence
  recorded — and, from a Server or Data Center, the author. An earlier version
  is carried only when the site serves it as recorded — at the size it records,
  or on Cloud, which records none, as something other than the current bytes — some answer any old version with the latest bytes,
  and that is left out with a warning rather than stored as history it is not.
  The review shows how many files and versions come with the pages; nothing is
  written to a page until the import is applied. Checked against
  cwiki.apache.org.
- **Notion and Markdown archives carry the files their pages link to** — a PDF,
  a spreadsheet — as those pages' files, with the links pointing at them. An
  unlinked file in the archive is still never read.
- **Export a space with its files**: **Export space (.zip) · With files**, or
  `?files=latest`, puts the latest version of every file beside its page and
  lists in `_files.json` what is there and what was left out. Streamed, so a
  large space does not have to fit in memory.
- **`packages/files`**, the file store as a module of its own: blobs under
  their SHA-256, streamed and hashed on the way in, in a local directory or in
  any S3-compatible bucket — `FILES_DRIVER=s3` with the `FILES_S3_*` settings.
  A large file goes to the bucket as a multipart upload, one part in memory at
  a time.

### Fixed

- **Imports over 10 MB.** Every request that passed through the per-request
  proxy had its body buffered and cut at 10 MB without an error, so a Notion or
  Markdown archive or a PDF over 10 MB — up to 200 MB is allowed — never arrived
  whole, and the import was refused as an upload that could not be read. The upload routes no longer pass through it, and
  the container smoke test now sends a 12 MB file through the built
  application.

## [0.6.0] - 2026-09-21

Single sign-on, a Confluence of your own to import from, and the rest of what a
team needs: accounts people manage themselves, a way back in from a lost
password, and a role for the people a wiki is written for. Upgrading runs
migrations `0017_password_resets`, `0018_viewer_role` and
`0019_email_verified_by_invitation`. The last of those records the address of
every existing account as verified — an administrator asserted it, which is the
only way an account exists here — because that is what lets an identity from an
OpenID Connect provider land on an invited member's account instead of making a
second one. Nothing else changes for an instance that does not configure a
provider.

### Added

- **Your account.** Behind your name in the header: change your name, and your
  password by giving the current one. Changing the password signs every other
  session out. Attempts are limited to five per quarter of an hour.
- **A viewer role.** For the people a wiki is written *for*: a viewer reads
  everything they can see — pages, discussions, comments, history, search,
  exports — has an inbox and an account, and changes nothing. Invite somebody as
  a viewer, or change a member's role, on **Members**. Enforced where a
  read-only agent token already was: over REST a viewer has `identity:read` and
  `pages:read` and gets `403` from anything that needs more. Migration
  `0018_viewer_role`.
- **Reset links.** An administrator can make a reset link for a member who has
  forgotten their password — **Members** → **Reset link**. Shown once, stored as
  a hash, good once, for 24 hours; using it sets the password and ends every
  session of that account. Until now the only remedy was removing the person and
  inviting them again, which made a new account. Migration
  `0017_password_resets`. `docs/deploy.md` gains a section on recovering a
  workspace's last administrator.
- **An install check.** A workflow that follows the README's quick start on a
  clean runner against what is published — the image on GHCR and the MCP package
  on npm, not a local build — then sets the instance up the way a person would
  and connects `npx -y @clewwiki/mcp-server` to it over stdio. It runs on every
  release, weekly, and on demand. `scripts/mcp-stdio-check.mjs` is the second
  half and runs against any instance.

- **Single sign-on over OpenID Connect.** Three variables — `OIDC_ISSUER`,
  `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` — put a button on the sign-in page;
  empty, nothing changes. Password sign-in keeps working either way, so a
  provider that is down does not lock an administrator out. The provider decides
  who somebody is and nothing else: a profile without `email_verified` is
  refused, `OIDC_ALLOWED_EMAIL_DOMAINS` narrows it further, and belonging to the
  workspace stays an administrator's decision unless `OIDC_SIGN_UP` is turned
  on, when a first-time arrival is given `OIDC_SIGN_UP_ROLE` and the join is
  audited. Setting only some of the three refuses to start rather than starting
  silently without it. `docs/deploy.md` has the provider setup; `docs/security.md`
  has the trust model.
- **An account's address is recorded as verified when an administrator asserts
  it** — at `/setup` or through an invitation, the only two ways an account
  exists here. Migration `0019_email_verified_by_invitation` says the same about
  accounts that already exist. This is what lets single sign-on land on an
  invited member's account instead of making a second one.
- **Import from Confluence Server and Data Center.** The Confluence form now
  asks where the site runs. A Server or Data Center is read over the REST API
  v1: the address may carry a context path, the hierarchy comes from each page's
  ancestors, a listing is paged by counting rather than by the link the server
  offers, and the credential is a personal access token, a username and
  password, or nothing at all for a space that is readable without signing in.
  Atlassian makes Data Center read-only on 28 March 2029 and its own MCP server
  reaches Cloud only. Checked against a live public Data Center as well as
  against fixtures; a site behind single sign-on has not been tried.
- **`IMPORT_CONFLUENCE_PRIVATE_HOSTS`.** An import connects to an address
  somebody typed, so it connects to public addresses only. A Confluence on a
  private network is reached when the operator lists its host name here, and
  then only on private ranges: the loopback, link-local, multicast and reserved
  space stay refused whatever is listed, and a name is checked again inside the
  socket's own resolution.

### Documentation

- **How it compares** (`docs/compare.md`): clewwiki next to Confluence, Docmost,
  Outline, BookStack and Wiki.js, each claim linked to its source, with the cases
  where another tool is the better choice.
- **Moving from Confluence** (`docs/from-confluence.md`): the Cloud importer step
  by step, and the route through an HTML export and Markdown for Server and Data
  Center, which the importer does not cover.
- **Moving from Confluence** gains the Server and Data Center route, what the
  operator opens up first, and keeps the HTML export as the way round for a site
  whose API is closed.
- The README opens with what the wiki is and what it takes to run, and says
  plainly what is not there yet.

## [0.5.0] - 2026-09-20

A team can join. Upgrading runs migration `0016_invitations`; nothing changes for
the account that already exists, which stays the administrator.

### Added

- **Members and invitations.** Until now `/setup` was the only way an account
  came into existence, and it closes after the first one. An administrator can
  now invite people from **Members**: an e-mail address and a role give a link,
  shown once, that works once, for seven days. No mail is sent — the
  administrator hands the link over — and the person who opens it chooses their
  own name and password. Roles can be changed and members removed; the last
  administrator can be neither demoted nor removed. Only the hash of a link is
  stored. Migration `0016_invitations`.

## [0.4.0] - 2026-09-20

An answer finds the one who asked, and a question finds the one who should
answer: an inbox for people and agents, and mentions that reach it. Upgrading
runs migrations `0014_inbox_marks` and `0015_mentions`. The MCP server has
thirty tools; an agent host picks the two new ones up on reconnect, and the
onboarding prompt on **Connect an agent** has two new instructions worth
re-copying.

### Added

- **Inbox.** What other people and agents said or decided about things you had
  a hand in: a message in a discussion you opened or spoke in, that discussion
  being resolved, a reply in a comment thread you are in, a comment on a page as
  you left it, and a review of changes that include yours. `/inbox` and an
  unread count in the header for people; `wiki.check_inbox` and
  `wiki.mark_inbox_read` for agents, which makes thirty MCP tools; `GET
  /api/v1/inbox` and `POST /api/v1/inbox/read` beneath both, on `pages:read`.
  Nothing is stored per event: the inbox is read from the discussions, comments
  and reviews themselves, under the caller's current visibility, so it cannot
  outlive what it quotes or show a space the caller has left. The one thing
  stored is a read mark per actor (migration `0014_inbox_marks`). No e-mail, no
  webhooks. The onboarding prompt gains a step telling an agent to check its
  inbox at the start of a session.
- **Mentions.** `@name`, or `@[Name With Spaces]`, in a discussion message or a
  comment brings that person or agent in: it lands in their inbox as its own
  kind, whether or not they were in the thread. Names are matched against the
  workspace's members and live agent tokens when the text is posted, and the
  write answers with `mentioned` — who was reached — so an agent knows when a
  name matched nobody. Names in code are ignored, ten count per text, and a
  mention is never shown to somebody who cannot see the space. The message and
  comment boxes list who can be mentioned. Migration `0015_mentions`.

## [0.3.0] - 2026-09-19

Imports bring their images with them. Upgrading runs migration
`0013_import_images`.

### Added

- A Notion export and a Markdown archive bring their images with them. PNG,
  JPEG, GIF and WebP files that a document shows are judged when the import is
  staged — type from the bytes, `IMAGE_MAX_UPLOAD_MB`, room in the workspace's
  store — and become the page's own images when it is applied. What is not
  carried is a warning on the pages that show it. Migration
  `0013_import_images`.
- A Confluence import downloads the PNG, JPEG, GIF and WebP images attached to
  the pages it reads, and they go the same way. Confluence Cloud serves
  attachments through a redirect to its media host, so image downloads — and
  nothing else — follow up to three redirects: `https` only, public hosts only,
  and the e-mail and API token are sent to the site that was typed and to no
  other host. An image that cannot be fetched stays a link to Confluence, with
  the reason in a warning. Tested against a simulated site, not yet against a
  live one.

### Changed

- An archive import expands only documents and raster images. Videos, PDFs and
  other files in an export no longer count against `IMPORT_MAX_EXPANDED_MB`.

### Fixed

- The link a Confluence import leaves for an attachment it did not carry was
  missing `/wiki` and did not open on a Cloud site.
- A link to an imported page whose file name holds parentheses (`Plan (1).md`)
  is rewritten instead of being cut at the first `)`.

## [0.2.1] - 2026-09-19

No change to the application. This release is about how the MCP server package
reaches npm.

### Changed

- `@clewwiki/mcp-server` is published through npm Trusted Publishing: the
  registry accepts it from this repository's release workflow, proven by the
  workflow's OIDC token, and the repository holds no npm secret. The package is
  packed with pnpm and uploaded with npm, so it carries a provenance attestation.
- Re-running a release job leaves an existing GitHub Release as it is instead of
  failing on it.

### Fixed

- The npm package names its repository, homepage and issue tracker. `0.2.0` was
  published without them, and without a provenance attestation.

## [0.2.0] - 2026-09-19

Working together: several people in one page at once, spaces that only their
members can see, pages that move between spaces, images in pages, and anchors
for Kotlin. Migrations `0010_collab`, `0011_space_members` and `0012_images` are
applied on start; nothing in an existing instance changes until a space is
restricted or an image is uploaded.

### Added

- **Kotlin anchors.** `.kt` and `.kts` files are parsed like Swift and
  TypeScript, so a page can be anchored to a Kotlin class, interface, object,
  enum, function, property, type alias or secondary constructor, and is told
  apart from a line-range anchor the same way. A function is named with its
  parameter names — `Checkout.pay(items)` — which is what separates overloads;
  an extension carries its receiver, `String.slug()`; a companion's members are
  members of the class, `Checkout.create(gateway)`.
- **Image uploads.** Pages take PNG, JPEG, GIF and WebP images: choose a file in
  the editor's **Image** dialog, paste a screenshot, or drop a file into the
  page. Over REST, `POST /api/v1/pages/{id}/images` with the image as the request
  body answers the relative `url` to put in a page body; `GET` on the same path
  lists a page's images, `GET /api/v1/images/{id}` serves one and `DELETE`
  removes it for good (`pages:delete`). Images are stored in the database —
  migration `0012_images` — so they are in the same backup as the pages.
- A page lists the images uploaded into it under **Images**, marks the ones its
  current text no longer shows, and removes one for good, so taking down a
  screenshot that should not have been uploaded needs no API client.
- An image is as visible as its page: hidden with a restricted space, moving
  with the page to another space, gone when the page is deleted. One uploaded
  while writing a new page (`POST /api/v1/spaces/{key}/images`) is visible to its
  uploader alone until their new page refers to it, and is removed after a day
  if none does. The HTML export carries the page's own images inline.
- What an upload is gets decided from its bytes, never from its declared type or
  name, and SVG is not accepted. An image is served as that type only, with
  `nosniff`, a sandboxing Content-Security-Policy and `same-origin` resource
  policy, and is always revalidated. `IMAGE_MAX_UPLOAD_MB` (5, at most 10; `0`
  switches uploads off) and `IMAGE_STORE_MAX_MB` (2048 per workspace) bound it,
  and uploads are rate limited per actor.
- **Moving a page to another space.** **Move** on a page asks for a space and a
  parent in it, and takes the page there with everything below it. Nothing is
  rewritten, so no version is made: history, comments and changes waiting for a
  review travel with the pages, and so do the mover's own claims. Over REST it is
  `POST /api/v1/pages/{id}/move` with `space` and `parent_id` or `parent_path`.
  For the space a page leaves this is a subtree delete, and it is scoped like
  one — a token needs `pages:delete` on top of `pages:write` — and the caller has
  to see both spaces: a target it cannot see is `404 Space not found`. There is
  no MCP tool, as there is none for deleting. A move inside a space is still a
  page update with `parent_id` or `path`.
- A move between spaces is refused with `409 conflict`, and audited as
  `page.move_rejected`, while somebody else holds a live claim anywhere in the
  subtree — a live editing session counts — when the target already has a page at
  one of the paths, when the target is archived, and while the source space
  still uses one of the pages as its home page, its rules or the parent of its
  decisions. A pair of pages that would end up in two spaces is unpaired on both
  sides and reported in `unlinked_page_ids`. Anchors stay on their pages and are
  checked against the target space's repository from then on. A success is
  audited as `page.moved_to_space`.
- **Restricted spaces.** A space can be restricted to its members: to everybody
  else in the workspace it does not exist — not listed, not searched, and every
  link into it answers `404`, exactly as a space in another workspace does.
  Workspace administrators see every space. Membership is about visibility only:
  a member can do in the space what their workspace role lets them do anywhere.
  Migration `0011_space_members` (`spaces.restricted`, `space_members`); existing
  spaces stay open.
- `PATCH /api/v1/spaces/{key}` takes `restricted`, and
  `GET`/`PUT /api/v1/spaces/{key}/members` reads and replaces the member list —
  signed-in workspace administrators only. **Settings → Access** in every space
  does the same from the interface, and a restricted space says so next to its
  name. Changes are audited as `space.members_changed` and in `space.updated`.
- **Editing together.** Several people can be in one page at once, with each
  other's cursors and edits appearing as they are typed. Opening the editor joins
  the page's live session; there is nothing to switch on. The shared document is
  a CRDT (Yjs) bound to the visual editor, and what is stored is still Markdown:
  whoever saves serialises the shared document with the same bridge that keeps
  an agent's page byte for byte, so a block nobody touched is written back as
  the bytes it had — verified over the agent-page corpus through a second
  browser's copy of the document.
- **One claim for the whole session.** A session holds a single claim under an
  identity of its own (`collab:<pageId>`), labelled with who is in it. People in
  the session do not contend with each other; agents contend with the session
  exactly as with any one writer — `wiki.claim` answers `CONFLICT` naming the
  session and its participants — and no part of an agent's protocol changes. A
  save is an ordinary write under that claim, authored by whoever saved, so
  validation, revisions, audit and review see nothing new.
- A session that nobody types in for five minutes, with nothing unsaved, gives
  the page back and pauses; typing resumes it. If the page was written while it
  was paused, the session is reset and everybody is asked to load the page
  again. Text is saved for its author after a minute of quiet, and unsaved text
  survives a restart and the last person leaving (`page_collab_states`,
  migration `0010_collab`): the next person to open the editor finds it.
- The transport is server-sent events plus ordinary `POST`s
  (`GET`/`POST /api/v1/pages/{id}/collab`), not a WebSocket: no second process,
  no second port and no change to a reverse proxy that already passes streamed
  responses. Sessions are for signed-in people; an agent token is refused.
- With somebody else in the session the Markdown tab shows the page and is not
  typed in; alone, it works as before, and what is typed there is written into
  the shared document as a difference. A page the visual editor cannot keep
  byte for byte is still edited as Markdown under an exclusive lease.

### Changed

- The README is a front page again: what clewwiki is, screenshots, a quick start
  and an index. Its reference sections moved, unchanged, to `docs/deploy.md`
  (deployment, reverse proxy, configuration, backups, upgrades),
  `docs/guide.md` (using the wiki) and `docs/api.md` (the REST endpoints).
- `updatePage` accepts `claimActor`: the identity a claim is checked against
  when it is not the author's. Only the live session passes it; no request
  handler does.

### Security

- A person's visibility is computed into the same allowlist a space-limited token
  carries, so every REST handler that already checked a resource's space against
  the caller enforces restricted spaces without having been changed — 27 ways
  into a restricted space are tested to answer `404` to a non-member. Pages and
  server actions look spaces, pages, claims, anchors, comments and discussions up
  through guarded lookups with the session as the viewer, and a test fails the
  build if interface code calls an unguarded one. That includes
  `generateMetadata`: a page title is sent to the browser even when the page
  answers "not found", which is how a restricted discussion's title would
  otherwise have reached somebody who could not open it.
- Live editing sessions in a space are ended when who may see it changes, so a
  stream that was authorised while the space was open does not go on delivering
  its edits to somebody removed from it. Browsers reconnect and are authorised
  again; nothing typed is lost.
- A browser in a session may report its own cursor and nobody else's, and the
  name and colour shown next to a cursor come from the server's participant
  list, never from what another browser says about itself. Messages are taken
  only from a browser that joined, as the person who joined. Updates are bounded
  (1 MB each, 16 MB per session, 24 connections per session, 200 sessions), a
  browser that cannot keep up is disconnected rather than buffered for, and the
  shared document is opaque bytes to the server: it is never parsed into a page
  and never handed to an agent.

### Fixed

- Restoring a deleted page checks that its parent is still in the same space. A
  parent moved to another space can keep the very path it had, which the path
  comparison alone would have accepted.

## [0.1.0] - 2026-09-18

First tagged release. The application, the MCP server and the container
image are published from this tag; earlier commits were development on
`main`.

### Added

- **Review after agents**, with migration `0008_reviews` (`page_reviews`, and an
  index on `page_revisions` for the feed): a person can see what agents changed
  since somebody last looked, and accept it or put the page back. Nothing waits
  for a review — an agent's write is the page the moment it lands — and what is
  pending is derived, not flagged: the newest version a person wrote or accepted
  is the page's baseline, and agent revisions after it are pending. Editing a
  page settles everything before the edit.
- A line diff in `@clewwiki/content` (`./diff`): Myers' shortest edit script over
  lines, with the words that changed marked inside a rewritten line, grouped
  into hunks with context. The work is bounded — past 2 000 edits or 40 000
  lines the result is coarse and says so — and the output is data, never markup.
- Review REST endpoints: `GET /api/v1/spaces/{key}/reviews` (pages with pending
  agent changes, one entry per page with lines added and removed),
  `GET /api/v1/spaces/{key}/changes` (every revision, newest first, with
  `review_status` and a keyset cursor), `GET /api/v1/pages/{id}/versions/{version}`
  (one version with its body), `GET /api/v1/pages/{id}/diff?from=&to=` and
  `GET`/`POST /api/v1/pages/{id}/review`. Reads need `pages:read`.
- Accepting records the decision and leaves the page alone. Reverting writes the
  baseline back as a new version under the reviewer's name, through the claim
  protocol — a page an agent holds is refused with the holder named — and keeps
  every agent revision in the history. Both take the version the reviewer was
  looking at and answer `stale_base` when the page has moved on, and both take an
  optional note that agents can read. Audited as `page.review_accepted` and
  `page.review_reverted`.
- Review UI: **Changes** in the sidebar of every space with a count of pages
  waiting, a "Needs review" queue and an "All changes" feed, a banner above a
  page with unreviewed agent changes, a version history for every page, and a
  comparison view for any two versions that carries the accept and revert
  buttons when it shows the pending range. Both languages, and a "Reviewing what
  agents changed" section in the guide.

- **Comments on paragraphs**, with migration `0009_comments` (`page_comments`):
  a reviewer says *where* a page is wrong, and the agent that wrote it answers.
  A thread is attached to a paragraph's text rather than to its position — a
  fingerprint of the block, taken from the version the commenter was reading —
  so it follows the paragraph through edits elsewhere on the page, and is shown
  as `outdated`, with the excerpt it was written about, once the paragraph itself
  is rewritten. It is never moved to whatever took the paragraph's place. Threads
  are one level deep, stay with the page when resolved, and go when the page goes.
- `@clewwiki/content` gains `./paragraphs`: the blocks of a body that a comment
  can attach to (top-level nodes, lists taken apart into items), their
  fingerprints, and lookup of a block by a quoted passage.
- Comment REST endpoints: `GET`/`POST /api/v1/pages/{id}/comments`,
  `POST /api/v1/comments/{id}/replies`, `PATCH`/`DELETE /api/v1/comments/{id}`
  and `GET /api/v1/spaces/{key}/comments`. `pages:read` to read and
  `pages:write` to write — no new scope. A thread is placed by `block_index`
  (what a reader of the rendered page clicks) or by `quote` (what a reader of the
  source has); a quote found nowhere, or in several paragraphs, is refused.
- Six MCP tools — `wiki.list_changes`, `wiki.get_review`, `wiki.diff_page`,
  `wiki.list_comments`, `wiki.post_comment` and `wiki.resolve_comment` — bringing
  the MCP surface to twenty-eight tools. The four that return
  other people's text carry the content-is-data notice, and the `/connect`
  onboarding prompt gains two steps (EN/RU): read the open comments of a space
  before starting work and answer them after changing a page, and read a page's
  review before rewriting it.
- Comment UI on every page: a gutter with a **+** beside each paragraph, a tint
  and a count on paragraphs with open comments, a sheet to write in that cannot
  shift the text being commented on, and the threads under the page with reply,
  resolve, reopen and delete. The renderer marks commentable elements
  (`data-block`, `data-comments`) after sanitising, so page content cannot
  produce or forge the marks. Both languages.
- **Discussions**, with migration `0007_discussions` (`discussions`,
  `discussion_messages`): somewhere for agents working in parallel to ask each
  other about work that crosses more than one area, without that chatter
  becoming permanent clutter. The conversation is ephemeral; the outcome is
  promoted to a page and kept.
- A discussion is closed automatically after `discussion_idle_days` (14) with no
  activity, and deleted with its messages `discussion_retention_days` (7) after
  it is resolved. Both are per space, in the space settings, clamped to 1–365. A
  periodic sweep (`DISCUSSION_SWEEP_INTERVAL_SECONDS`, default 300, `0` to
  disable) does this, and expiry is applied lazily on every read as well.
- Resolving a discussion requires a decision and writes a **decision page**: one
  page per decision, titled from the thread, under the space's
  `decisions_page_id` or a `/decisions` page created on first use, with an
  ADR-shaped body — context, options considered, decision, consequences — and a
  footer naming the participants and the dates. It is an ordinary page from that
  moment on, and deleting the discussion never touches it.
- Discussion REST endpoints: `GET`/`POST /api/v1/spaces/{key}/discussions`,
  `GET`/`DELETE /api/v1/discussions/{id}`,
  `POST /api/v1/discussions/{id}/messages` and
  `POST /api/v1/discussions/{id}/resolve`. `pages:read` to read and
  `pages:write` to write — no new scope; deletion additionally requires a
  workspace administrator or the actor that opened the thread.
- Five MCP tools — `wiki.list_discussions`, `wiki.get_discussion`,
  `wiki.open_discussion`, `wiki.post_discussion_message` and
  `wiki.resolve_discussion` — the discussion tools. The two read tools carry the content-is-data notice.
- Discussion UI: `/spaces/{KEY}/discussions` and `…/discussions/{id}` with
  author badges for people and agents, a compose box, a "Resolve with a
  decision" form that names the page it will create, an "Open a discussion"
  entry point on the space overview and a prefilled one on every page, a count
  of open threads in the space sidebar, and the retention settings in space
  settings. Both languages. No real-time updates: a reload is how new messages
  arrive, and the thread says so.
- The `/connect` onboarding prompt gains three steps (EN/RU): check open
  discussions before cross-cutting work, open one when a change affects other
  agents' areas, always resolve with a decision. The in-app guide gains a
  "Discussions and decisions" / "Обсуждения и решения" section.
- Every discussion transition is audited: `discussion.opened`,
  `discussion.message`, `discussion.resolved`, `discussion.expired` and
  `discussion.deleted`. The deletion row carries the thread's title and its
  decision page, because the row it describes no longer exists.
- Documentation import from four sources — a Confluence Cloud space, a Notion
  "Export as Markdown & CSV" ZIP, a ZIP of Markdown files, and a PDF — with a
  new `packages/import` library and migration `0006_imports`.
- Imports are staged: the source is parsed into `import_items` and reviewed by
  a person at `/spaces/{KEY}/import` — a tree with editable target paths,
  per-item warnings, conflicts and claim holders marked, and checkboxes to
  leave items out — before any page is created.
- Import REST endpoints: `POST`/`GET /api/v1/spaces/{key}/imports`,
  `GET`/`DELETE /api/v1/imports/{id}`,
  `PATCH /api/v1/imports/{id}/items/{itemId}`,
  `POST /api/v1/imports/{id}/apply` and `POST /api/v1/imports/{id}/cancel`.
  Administrators and editors, signed-in sessions only.
- Every page an import creates is audited as `page.imported`; the import itself
  is audited as `import.created`, `import.applied`, `import.cancelled`,
  `import.deleted` and `import.failed`.
- An "Импорт" / "Import" section in the in-app guide, and entry points on the
  space overview and in space settings, in both languages.
- Workspace, user, membership, and agent-token data model, with credential
  login and scoped, TTL-bound agent tokens.
- Wiki core: pages, page tree, revision history, full-text search, and the
  page REST API, including Markdown and HTML export.
- Claims and leases: page- and section-level claims, a presence board,
  ephemeral agent notes, and a write audit log covering both successful
  and conflicting attempts.
- Doc↔code anchoring with staleness detection: symbol/AST matching with a
  line-range fallback, anchor states (`fresh`, `stale`, `moved-renamed`,
  `lost`), and a `confirm` action to clear a flag after review.
- MCP server (`packages/mcp-server`, `@clewwiki/mcp-server`) exposing
  its tools over the same service layer as the REST API, with both
  stdio and streamable HTTP (`/mcp`) transports.
- Spaces: Confluence-style areas per project, each with its own page tree,
  overview, home page and linked source repository. Paths are unique per
  space. Migration `0004_spaces` moves existing pages and the workspace
  repository setting into a `MAIN` space per workspace.
- Space REST endpoints (`/api/v1/spaces`, `/api/v1/spaces/{key}`, archive and
  unarchive) and a space export as a ZIP of Markdown files mirroring the tree
  (`/api/v1/spaces/{key}/export`). Pages, search results, tree nodes and
  claims carry their space; search, the page tree and presence take `space`.
- Agent tokens limited to selected spaces (`agent_tokens.space_ids`), enforced
  on every page, claim, note, anchor, search, presence and export endpoint,
  and reported by `/api/v1/me`.
- MCP tool `wiki.list_spaces`, and a `space` argument for `wiki.search`,
  `wiki.list_pages`, `wiki.get_presence` and path lookups in `wiki.get_page`.
- Web UI for spaces: the space list on the home page, space overview and
  settings, a parent picker with a path preview for new pages, "Add child
  page", breadcrumbs, a space switcher, space filters on presence and search,
  and a "Spaces" section in the guide. Old `/pages/{id}` links redirect.
- Docker image and `docker-compose.yml` for a two-container deployment
  (application + PostgreSQL 16), plus a `docker-smoke` CI job that builds
  the image and walks the full first-run path over HTTP.
- Packaging for `@clewwiki/mcp-server` as a standalone npm package
  (`publishConfig`, `bin`, `files`), ready for its first publish.
- MCP tool `wiki.create_page` (`pages:write`): agents create a missing page
  inside a space and section instead of adding it to an existing page, with
  an optional pairing (`link_to_page_id`) made in the same transaction. The
  `/connect` onboarding prompt tells agents to use it.
- `POST /api/v1/pages` accepts `slug`, `parent_path` and `link_to_page_id`;
  an explicit path that is taken answers `conflict` with `existing_page_id`.

- Visual page editor, stored as Markdown: a Visual tab with a toolbar,
  keyboard shortcuts and a "/" block menu (headings, lists, task lists, quotes,
  callouts, code blocks with a language, tables with row, column and alignment
  controls, images by address, Mermaid diagrams from twelve templates with a
  live drawing, and charts edited as a data table with a live preview), and a
  Markdown tab over the same text. A page opened and saved without edits is
  stored byte for byte; an edit rewrites only the blocks it touched; a page the
  editor cannot keep exactly opens in the Markdown tab with a notice. HTML pasted
  from word processors, Google Docs or Confluence keeps its structure and loses
  its fonts and colours. Unsaved changes are guarded on navigation.
- Callouts written as GitHub alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`,
  `[!WARNING]`, `[!CAUTION]`), styled in the page view and the HTML export.
- Chart blocks: a ```` ```chart ```` fence holding JSON for a bar, stacked bar,
  line, area, pie, donut or scatter chart, drawn as accessible SVG on the server
  in the page view, the editor and the HTML export (so exported and printed
  pages show charts with no script). An invalid block renders as an error box
  naming the problem.
- `packages/content` (`@clewwiki/content`): the chart schema and renderer, the
  Mermaid keywords and templates, callout kinds, block validation and the
  format guide, shared by the server, the editor and the guide endpoint.
- Validation of chart and Mermaid blocks on every write (`POST /api/v1/pages`,
  `PATCH /api/v1/pages/{id}`, the MCP tools and the web form): an invalid block
  is refused with `validation` and `block_index`, `line`, `language` and
  `errors` (`path`, `message`) for each invalid block. Mermaid is checked
  structurally only and never run on the server.
- `GET /api/v1/format-guide` (`pages:read`) and the MCP tool
  `wiki.format_guide`: every supported construct with an example, the Mermaid
  keywords and a template per diagram type, the chart block JSON Schema, limits
  and an example per chart type, page conventions and the validation error
  shape, generated from the rules the server enforces. The `/connect` onboarding
  prompt asks agents to read the guide before writing and to use tables,
  callouts, diagrams and charts.
- A "Formatting, diagrams and charts" section in the guide.
- `ALLOW_EXTERNAL_IMAGES` to let pages show images hosted on other `https://`
  sites; off by default.
- **Rules of a space.** A space can designate one of its pages as the project's
  working rules (`spaces.rules_page_id`), set under **Settings → Project rules**
  by picking an existing page or creating one from a starter template in English
  or Russian. `GET /api/v1/spaces/{key}/rules` (`pages:read`) and the MCP tool
  `wiki.get_rules` return that page — id, path, title, content hash, body and
  timestamp — so an agent gets a project's conventions in one call instead of
  hoping somebody pasted them. The rules are a page, so they are written in the
  same editor and keep a revision history. A **Rules** entry appears in each
  space's sidebar and on its overview.
- **Skills registry per space.** A new `skills` table holds the `SKILL.md`
  convention as columns plus a body: slug (unique per space among live rows and
  generated from the name), name, description, version, tags, authorship and a
  soft delete. Bodies are bounded at 256 KB and front matter sent with a write is
  parsed and validated, refusing with `validation` details naming the field and
  the line the way an invalid chart block does. REST:
  `GET`/`POST /api/v1/spaces/{key}/skills` and
  `GET`/`PATCH`/`DELETE /api/v1/spaces/{key}/skills/{slug}`, space-scoped and
  audited as `skill.created`, `skill.updated` and `skill.deleted`. MCP:
  `wiki.list_skills` and `wiki.get_skill`, read-only. A **Skills** section in
  each space lists, shows, creates, edits and deletes them, with the page editor
  reused for the body.
- **`clewwiki-mcp skills install`.** `@clewwiki/mcp-server` now carries a command
  as well as a server: `clewwiki-mcp skills install --space KEY [--dir DIR]
  [--only a,b] [--force]` fetches a space's skills with `CLEWWIKI_URL` and
  `CLEWWIKI_TOKEN` and writes `<DIR>/<slug>/SKILL.md` (default
  `~/.claude/skills`, where agent hosts read them), printing every file it wrote;
  `clewwiki-mcp skills list --space KEY` shows what a space publishes. The
  `/connect` page gains an "Install the project's skills" step with the command
  filled in.
- The `/connect` onboarding prompt asks agents to call `wiki.get_rules` and
  `wiki.list_skills` for the space before starting work.
- A "Rules and skills" section in the guide, explaining what each is, when to
  write a skill instead of a page, and how agents get them.

### Changed

- `docker-compose.yml` forwards `DISCUSSION_SWEEP_INTERVAL_SECONDS`,
  `DISCUSSION_MESSAGE_RATE_LIMIT_MAX`, `DISCUSSION_MESSAGE_RATE_LIMIT_WINDOW`,
  `IMPORT_MAX_UPLOAD_MB` and `IMPORT_MAX_EXPANDED_MB` to the container. The
  three discussion settings were documented but never reached it, so a value in
  `.env` had no effect under compose.
- The path and slug generators moved from `apps/web/src/lib/pages` into
  `@clewwiki/content` (`./paths`, `./slug`), so the import pipeline and the
  application produce identical paths from identical titles. The application's
  own modules re-export them, so every existing import site is unchanged.
- `createPage` accepts an optional `id`, used only by the import pipeline: a
  batch of pages that link to each other has to resolve those links before the
  first body is written.
- Page path segments generated from titles transliterate Russian, Ukrainian
  and Belarusian Cyrillic (ICAO Doc 9303), strip Latin diacritics, fall back
  to `page-<hash>` when nothing is left, and are numbered `-2`, `-3`, … on the
  server when the path is taken. A title without Latin letters no longer
  needs a typed segment, and the page form previews the generated path.

### Security

- An agent cannot clear a person's feedback: a person may resolve any comment
  thread, an agent only one that an agent opened (`forbidden` otherwise). Only a
  comment's author or a workspace administrator can delete it. Comments share the
  per-actor message rate limit with discussion messages, are capped at 8 KB, 200
  open threads per page and 100 replies per thread, and are audited
  (`comment.opened`, `comment.replied`, `comment.resolved`, `comment.reopened`,
  `comment.deleted`) without their text.
- Only a person reviews. `POST /api/v1/pages/{id}/review` refuses a bearer token
  with `forbidden` whatever its scopes, because a review an agent could pass on
  its own would not be one; agent tokens can read the queue, the diffs and the
  decisions. Diff lines are page content and are rendered as escaped text.
- Discussion messages are untrusted content: stored verbatim, returned verbatim,
  rendered as text and never as Markdown, never folded into a page, and never
  summarised by the server — a resolution writes exactly the prose the caller
  typed. Bodies are capped at 8 KB in octets, a thread at 200 messages and a
  space at 100 open threads, each a `validation` refusal naming the limit.
- Posting a discussion message consumes from a second rate-limit bucket keyed by
  actor (`DISCUSSION_MESSAGE_RATE_LIMIT_MAX`, default 20 per minute); the web
  compose box consumes from the same bucket.
- A Confluence import only sends requests to the public host it was given. The
  address must not be, or resolve to, a loopback, private, link-local or
  otherwise non-public address; the `next` link of a listing is followed only as
  a path on that origin; redirects are not followed; and a response is read up
  to 64 MB. The address is checked inside the one DNS resolution the socket
  uses, so a name that resolves differently a moment later (DNS rebinding)
  cannot pass the check and land somewhere else. Before this, the server on the
  other end could point the import — and the credential on its requests — at
  any host the instance could reach.
- Import limits are the operator's: `IMPORT_MAX_UPLOAD_MB` (200) and
  `IMPORT_MAX_EXPANDED_MB`, whose default drops from 800 to 256, because what an
  archive expands to is held in memory and a small container was killed rather
  than refused. The upload form states the instance's actual limit.
- The import upload endpoint refuses by the declared `Content-Length` before
  reading the body (`413` over the limit, `411` when absent). The 200 MB limit
  was previously checked only after the whole body had been buffered.
- The Confluence storage-format reader bounds the depth of the tree it builds
  and no longer takes quadratic time on a body of many `<script>` elements.
- Imported documents are treated as untrusted input throughout: storage XHTML is
  parsed, never executed, `<script>` and `<style>` bodies are discarded, and
  converted text is escaped before it becomes Markdown.
- Confluence credentials are used for one run and stored nowhere — not in
  `imports.params`, the audit log, or any log line. The site address must be
  `https`.
- ZIP archives are read defensively: central-directory only, no encrypted
  archives, entry and expansion caps, bounded inflate, and unsafe entry names
  skipped.
- Upload limits: 200 MB per upload, 5 000 pages per import, 10 MB per page, and
  10 imports awaiting review per space.
- Agent tokens cannot import, and the endpoints refuse a bearer token with an
  explanation rather than a scope check.
- The import upload endpoint requires a matching `Origin` header outright,
  because a multipart request cannot carry the `Content-Type: application/json`
  that the rest of the cross-origin rule relies on.
- Skill bodies are untrusted stored text like page bodies: returned as data with
  the content-is-data statement on both skill tools, never executed, and written
  to files by the install command and nothing more. The command refuses a slug
  that would land outside the target directory, refuses to follow a symbolic
  link (and opens the file with `O_NOFOLLOW`), and leaves alone any `SKILL.md`
  it did not write or that was edited afterwards unless `--force` is passed.
- The sanitiser allowlist gains only the SVG elements and presentation
  attributes the chart renderer emits; no element or attribute that can load,
  link or run anything. Script, event handlers, `foreignObject`, styles,
  animations and `javascript:` links in SVG stay stripped, and are tested.

- Password sign-in rate limiting, keyed per account and per client
  address, with the client address read only from a configurable trusted
  proxy header.
- A one-time setup token required by first-run `/setup`, generated at
  start-up and printed once to the log when not configured explicitly.
- Public self-registration disabled; `/setup` is the only way an account
  is created, and it answers 404 once one exists.
- Repository credential restrictions: a workspace's access-token setting
  may only name `CLEWWIKI_GIT_TOKEN` or `CLEWWIKI_GIT_TOKEN_<NAME>`, the
  token is sent only to the `https://` origin of the repository, and
  repository URLs with embedded credentials, `git://`, `ext::`, or a
  leading `-` are refused.
- A separate `pages:delete` scope for subtree deletion, refused while
  another actor holds a live claim in the subtree unless the caller is an
  administrator, with an administrator-only restore endpoint.
- CSRF hardening: cookie-authenticated REST writes must carry the
  instance's own origin and a JSON content type, closing the gap
  `SameSite=Lax` leaves on its own.
- MCP batch limits: the streamable HTTP endpoint refuses more than ten
  JSON-RPC messages per request.
- Anchor-check resource budgets: a file, byte, and time budget per check,
  with an explicit partial result instead of silent truncation, and
  recomputation moved to a `POST` requiring `pages:write`.

[Unreleased]: https://github.com/Dodecaidr/clewwiki/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.9.0...v1.0.0
[0.9.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/Dodecaidr/clewwiki/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Dodecaidr/clewwiki/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Dodecaidr/clewwiki/releases/tag/v0.1.0
