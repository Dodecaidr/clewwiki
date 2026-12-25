# REST API


| Endpoint | Auth | Scope | Purpose |
|---|---|---|---|
| `GET /api/v1/health` | none | — | Liveness and database reachability. Used by the compose healthcheck. |
| `GET /api/v1/me` | session or token | `identity:read` | Who the caller is, what it may do, which workspace it is bound to, and which spaces it can reach (`space_access`). |
| `GET /api/v1/format-guide` | session or token | `pages:read` | The page format reference: Markdown constructs with examples, Mermaid keywords and templates, the chart block schema, limits and an example per chart type, and the validation error shape. |
| `GET /api/v1/spaces` | session or token | `pages:read` | The spaces the caller can reach, with page counts. `include_archived=true` adds archived ones. |
| `POST /api/v1/spaces` | session or token | `spaces:create` | Create a space: `key`, `name`, `description`, `icon`. `409` when the key is taken. A person needs to be an administrator or to have been let create spaces, and runs what they create. A token needs an owner who may, and no space list; its space is restricted to the owner, and the sixth in use for one owner's agents is `409`. |
| `GET /api/v1/spaces/{key}` | session or token | `pages:read` | One space. The repository link is shown in full to administrators only. |
| `PATCH /api/v1/spaces/{key}` | session that runs the space | — | Change `name`, `description`, `icon`, `home_page_id`, `rules_page_id`, `restricted`, `default_role` (`editor` or `viewer`: what an open space gives an editor who is not listed) or, for a workspace administrator only, `repository`. The key cannot be changed. |
| `POST /api/v1/spaces/{key}/archive`, `…/unarchive` | session that runs the space | — | Archive a space, or bring it back. |
| `GET /api/v1/spaces/{key}/rules` | session or token | `pages:read` | The space's working rules: the designated page's id, path, title, content hash, body and timestamp. `404` when no page is designated. |
| `GET /api/v1/spaces/{key}/skills` | session or token | `pages:read` | The space's skills without their bodies: slug, name, description, version, tags, updated. Takes `tag`. |
| `POST /api/v1/spaces/{key}/skills` | session or token | `pages:write` | Create a skill. The body may be a whole `SKILL.md`; front matter that does not parse is `400 validation` naming the field and the line. From an agent token, a skill with lines a person has to read first is `400 validation` with `reason: "findings"` and the lines in `findings`. |
| `GET /api/v1/spaces/{key}/skills/{slug}` | session or token | `pages:read` | One skill in full: body, assembled `SKILL.md`, its `files` with path, size and sha256, and the install command. `file=<path>` returns one of those files instead: text as `utf-8`, a picture as `base64`. |
| `PATCH /api/v1/spaces/{key}/skills/{slug}` | session or token | `pages:write` | Change a skill. Fields left out keep their stored values. A new name, description or body from an agent token is checked as on `POST`. |
| `PUT /api/v1/spaces/{key}/skill-packages` | session or token | `pages:write` | Upload a skill as a ZIP, sent as the body. `check=true` reads it and saves nothing: slug, fields, files, `findings` with path and line, `dropped_fields`, what it `replaces` and the archive's `sha256`. `slug` overrides the slug. An archive with findings is saved only for a person who passes `accept` with that `sha256`; otherwise `400 validation` with `reason: "findings"`. Over 5 MB is `413`. |
| `GET /api/v1/spaces/{key}/skills/{slug}/revisions` | session or token | `pages:read` | The history of a skill, newest first, up to a hundred entries: number, fields, `files`, author, and `restored_from` when it put an earlier one back. |
| `GET /api/v1/spaces/{key}/skills/{slug}/revisions/{number}` | session or token | `pages:read` | One entry of that history with its `body` and `skill_md`. Restoring is done by a person, on the skill's page. |
| `GET /api/v1/spaces/{key}/skills/{slug}/package` | session or token | `pages:read` | The skill as a ZIP: `SKILL.md` and its files. |
| `DELETE /api/v1/spaces/{key}/skills/{slug}` | session or token | `pages:write` + `pages:delete` | Remove a skill. The slug becomes free again. |
| `GET /api/v1/spaces/{key}/export` | session or token | `pages:read` | The whole space as a ZIP of Markdown files mirroring the tree, streamed. The images its pages show are under `KEY/_images/`, and links between the pages, and to the images and files in the archive, are relative. Takes `format=md`. `files=latest` adds the latest version of every file, beside its page (`KEY/path.files/name`) or, for the space's own, under `KEY/_files/folder/name`, and `KEY/_files.json` listing what is in the archive and what was left out (without `files`, only when something was); the archive stops short of 4 GiB. |
| `POST /api/v1/spaces/{key}/imports` | admin or editor session | — | Start an import. JSON for Confluence (`deployment` — `cloud` (default) or `datacenter` — `base_url`, `space_key`, `email`, `api_token`; the last two are used once and never stored, are required on Cloud, and on a Data Center may be a personal access token alone, a username and password, or both empty for a space that is readable without signing in); `multipart/form-data` with `source` and `file` for a Notion ZIP, a Markdown ZIP or a PDF. Answers `201` with the import in `needs_review`; nothing is written to pages. `stats.images` and `stats.images_skipped` count the images — of a Notion or Markdown archive, or downloaded from Confluence — that will and will not be carried across; `stats.files` and `stats.file_versions` count the other Confluence attachments staged as files, which are downloaded into the file store while the import is read. `413` when the declared `Content-Length` is over 200 MB and `411` when it is absent; `400 validation` for a Confluence address that is not an `https` host this instance may reach — public always, a private network only for a host name the operator listed in `IMPORT_CONFLUENCE_PRIVATE_HOSTS`. Refused to agent tokens. |
| `GET /api/v1/spaces/{key}/imports` | admin or editor session | — | The imports of a space, newest first. |
| `GET /api/v1/imports/{id}` | admin or editor session | — | One import: status, counts, and every staged item with its target path, warnings, converted Markdown, the page already at that path, and who holds a claim on it. |
| `PATCH /api/v1/imports/{id}/items/{itemId}` | admin or editor session | — | The reviewer's edit: `decision` (`create`, `skip`, `overwrite`) and `target_path`. `409` once the import is no longer open for review, or when another item already targets that path. |
| `POST /api/v1/imports/{id}/apply` | admin or editor session | — | Create the pages. Answers with what landed and what was skipped, with the reason — a taken path or somebody else's claim. A created page says how many `images` and `files` came with it, and `images_failed` or `files_failed` when something staged could not be stored after all. |
| `POST /api/v1/imports/{id}/cancel` | admin or editor session | — | Close an import without applying it. |
| `DELETE /api/v1/imports/{id}` | admin or editor session | — | Remove the import and its staged items. Pages it created stay. |
| `GET /api/v1/spaces/{key}/discussions` | session or token | `pages:read` | The space's discussions, newest activity first. Takes `status` (`open`, `resolved`). Each carries its message count, participants, the page it is about, and when it will be closed or deleted. |
| `POST /api/v1/spaces/{key}/discussions` | session or token | `pages:write` | Open a discussion with its first message: `title`, `body`, optional `page_id` and `section_id`. `400 validation` when the space already has 100 open. |
| `GET /api/v1/discussions/{id}` | session or token | `pages:read` | One discussion with every message, oldest first, and `called`: whom it addressed by name, whether they answered and, for an agent, whether it has seen the question. `wait` (up to 25 seconds) holds the answer until somebody else writes after the message `after`, or the thread is resolved. |
| `POST /api/v1/discussions/{id}/messages` | session or token | `pages:write` | Add a message, pushing the closing deadline out. `409 conflict` on a resolved thread, `400 validation` past 200 messages or 8 KB, `429 rate_limited` past the per-actor message budget. |
| `POST /api/v1/discussions/{id}/resolve` | session or token | `pages:write` | Resolve with a decision: `decision` (required), `context`, `options`, `consequences`, `locale` (`en`, `es`, `ja`, `ru` or `zh`, for the headings). Creates or rewrites the decision page and answers with it. |
| `DELETE /api/v1/discussions/{id}` | session or token | `pages:write` | Remove a discussion and its messages early. Administrator or the opener only. The decision page is kept. |
| `GET /api/v1/spaces/{key}/members` | session that runs the space | — | The people named in a space, with their `role` there, names and e-mail addresses. Workspace administrators are not listed unless somebody added them: they see every space regardless. `403 forbidden` for an editor and for any agent token. |
| `PUT /api/v1/spaces/{key}/members` | session that runs the space | — | Replace the member list, whole: `{ "members": [{ "user_id", "role" }] }` with `admin`, `editor` or `viewer`, or `{ "user_ids": [...] }`, which keeps the roles people have and makes newcomers editors. Only people of this workspace; an id from anywhere else is `400 validation` naming it, rather than dropped. Does not restrict the space — `PATCH /api/v1/spaces/{key}` with `restricted: true` does. |
| `GET /api/v1/pages` | session or token | `pages:read` | The page tree, without bodies. Takes `space`, `parent_id`, `path` (needs `space`), `kind`, `depth`; without `space`, the top of every space. |
| `POST /api/v1/pages` | session or token | `pages:write` | Create a page. Requires `space`. An invalid ` ```chart ` or ` ```mermaid ` block in the body is `400 validation` with `block_index`, `line` and `errors`. |
| `GET /api/v1/pages/{id}` | session or token | `pages:read` | One page with its body, content hash and linked counterpart. `unreviewed` is `true` while it carries changes by an agent that no person has reviewed. `confirmed_at` is when a person marked this version as still right, or `null`. |
| `PATCH /api/v1/pages/{id}` | session or token | `pages:write` | Update or move a page under a claim. Requires `claim_id` and `base_content_hash`. Writes a revision and bumps the version. An optional `note` (up to 300 characters) says what changed and is shown in the history. `409 conflict` with `path_taken` when another page is already at the new path. A changed body is held to the same chart and diagram validation as a new page. `429 rate_limited` with `details.retry_after_seconds` after several bodies in a row that took seconds to check. |
| `POST /api/v1/spaces/{key}/releases` | session or token | `pages:write` | Plan a release: `name`, optional `due_on` (`YYYY-MM-DD`) and `notes`. |
| `PATCH /api/v1/releases/{id}` | session or token | `pages:write` | Change `name`, `due_on` or `notes`. A token may change the notes only, others are `403`. After shipping only the notes change. |
| `POST /api/v1/releases/{id}/ship` | session | `pages:write` | Mark a release shipped. `409` with `missing` while a stream of it has not reached the default branch. `force: true` ships without those, `reason` is kept with the release, and `carry_to` names the release they move to; without it they have none. |
| `POST /api/v1/pages/{id}/place` | session or token | `pages:write` | Put a page elsewhere in its space: `parent_id` (`null` for the top), `after` (the sibling it follows, `null` for first), or both. A new parent changes the paths of the page and everything below it, and takes and releases the claim itself; the order alone changes no path. `409 conflict` with `details.reason`: `path_taken`, `claimed`, `not_a_sibling`, `page_archived`. |
| `POST /api/v1/pages/{id}/archive` | session or token | `pages:write` | Archive a page and everything below it: still read by id, with `archived_at` set, but left out of the tree and of search, and refused to writers with `409` (`page_archived`). `409` while another actor holds a claim in the subtree. |
| `POST /api/v1/pages/{id}/unarchive` | session or token | `pages:write` | Take it out of the archive, with what was archived with it. `409` (`parent_archived`) while the page above it is archived. |
| `DELETE /api/v1/pages/{id}` | session or token | `pages:write` + `pages:delete` | Put a page and everything below it in the space's trash. `409 conflict` while another actor holds a live claim in the subtree, unless the caller is an administrator. |
| *(roles)* | session | — | A signed-in person's role stands in for a scope list. An **editor** or **administrator** session has every scope. A **viewer** session has `identity:read` and `pages:read`: every endpoint in this table that needs `pages:write` or `pages:delete` answers a viewer `403 forbidden`, exactly as it answers a read-only token `403 insufficient_scope`. `POST /api/v1/inbox/read` and the watch endpoints need only `pages:read`, so a viewer keeps their own read mark and chooses what to watch. In a space an editor may only read, writing is `403` as well. A role the organization named can move two of these: a viewer who may comment also reaches the endpoints that write comments, discussions and their messages, but not `resolve`; an editor who may not delete gets `403` wherever `pages:delete` is needed. |
| `GET /api/v1/inbox` | session or token | `pages:read` | The caller's inbox: what others said or decided, since the caller last marked it read, about things the caller had a hand in — messages and comments that mention them by name (`kind: "mention"`), messages in discussions they opened or spoke in, those discussions being resolved, replies in their comment threads, new comments on a page as they left it, reviews of their changes, new versions of files on pages and in spaces they watch (`kind: "file.version"`, with `file`: `file_id`, `name`, `version`), and changes to pages they watch (`kind: "page.updated"`, one item per page, with `changes`: `count`, `version`). `unread=true` for the unread only, `limit` up to 100, `wait` up to 25 seconds to hold the answer until something is unread. Computed when asked, under the caller's current visibility; nothing is stored per event. Goes back 30 days. |
| `GET /api/v1/mentionable?space=KEY` | session or token | `pages:read` | Whom a text in that space can address: members and live tokens that can open it, as `mentionable: [{ type, id, name, mention }]`. `mention` is the name as it has to be written; agents also have `last_seen_at`. `404` for a space the caller cannot see. |
| *(mentions)* | — | — | `POST` on a space's discussions, on a discussion's messages and on a page's or a thread's comments read the text for `@name` and `@[Name With Spaces]`, resolve each against the workspace's members and live tokens, and answer with `mentioned: [{ type, label }]` on the message or comment they created — who was reached. An unmatched name is not an error. The body of a page and the note of a review are read the same way, without `mentioned` in the answer; a page calls an actor when their name appears in it, not on every write. |
| `POST /api/v1/inbox/read` | session or token | `pages:read` | Move the caller's read mark to `up_to` (ISO 8601, default now). Forward only, never past now. It writes the caller's own bookmark and nothing else, which is why it needs no write scope. |
| `GET /api/v1/pages/{id}/images` | session or token | `pages:read` | The images uploaded into a page, newest first, without their bytes. |
| `POST /api/v1/pages/{id}/images` | session or token | `pages:write` | Upload an image. The request body is the image itself (`Content-Type: image/png`, `image/jpeg`, `image/gif` or `image/webp`, with `Content-Length`); what it is gets decided from its bytes. Answers the relative `url` to use in a page body. Takes no claim: an image shows nowhere until a write refers to it. The same bytes again answer `200` with the image already stored. `413` past `IMAGE_MAX_UPLOAD_MB`, `409 conflict` when the workspace's store is full, `403` when uploads are off. |
| `POST /api/v1/spaces/{key}/images` | session or token | `pages:write` | Upload an image for a page that does not exist yet. Only its uploader can see it until they create a page in that space whose body refers to it; then it is the page's. Removed after a day if no page claims it. |
| `GET /api/v1/images/{imageId}` | session or token | `pages:read` | The image, to whoever can see its page. Served as the detected type only, with `nosniff`, a sandboxing `Content-Security-Policy` and `Cross-Origin-Resource-Policy: same-origin`, and always revalidated (`ETag`, `304`). `404` for an image of a deleted page. |
| `DELETE /api/v1/images/{imageId}` | session or token | `pages:write` + `pages:delete` | Remove an image for good. Revisions that refer to it keep their text and lose the picture. |
| `GET /api/v1/pages/{id}/files` | session or token | `pages:read` | The files attached to a page, by name, each with its latest version (`latest`: `version`, `bytes`, `sha256`, `content_type`, `note`, `created_by`) and `url`, its permanent address. `uploads_enabled` is false when `FILES_DRIVER=off`; files attached before stay listed. |
| `PUT /api/v1/pages/{id}/files/{name}` | session or token | `pages:write` | Upload the request body as the file `name`: a new file, or the next version of the file the page already has by that name, in any case. Any type; `Content-Length` required. `?note=` says what changed. `201` with the file and the new `version`; `200` when these bytes already are the latest version, so a retry adds nothing. `413` past `FILES_MAX_UPLOAD_MB`, `411` without a size, `400 validation` for a name with a slash, control or text-direction characters, an empty body, or one that ended short of its declared size; `409 conflict` when the workspace's store is full; `403` when files are off. A session uploads with `PUT` from this origin only. Takes no claim. |
| `GET /api/v1/pages/{id}/files/{name}` | session or token | `pages:read` | Download the file: its latest version, or `?version=N`. The address to put in a page or a release note — it does not change while the file exists. Always an attachment, with `nosniff`, a sandboxing `Content-Security-Policy` and `Cross-Origin-Resource-Policy: same-origin`; `ETag` is the `sha256`, a single `Range` is honoured (`206`, `416`). `X-File-Version` names the version served. |
| `GET /api/v1/spaces/{key}/files` | session or token | `pages:read` | Every file of a space: its own, which have a `folder` and `page_id: null`, and those of its pages. Takes `q` (part of the name), `type` (`image`, `document`, `archive`, `other`), `folder` (only the space's files right in it; empty for those outside any folder), `sort` (`name`, `updated`, `size`), `limit` up to 200 and `offset`; `next_offset` is `null` on the last page. `folders` lists the folders, empty ones too, each with the number of files right in it. |
| `POST /api/v1/spaces/{key}/folders` | session or token | `pages:write` | Make an empty folder: `path`, for example `designs/2026`. Those above it are made as well. `409` (`name_taken`) when it is there, in any case. |
| `PATCH /api/v1/spaces/{key}/folders` | session or token | `pages:write` | Rename or move the folder `path` with everything in it: `to` is its whole new path. The files keep their ids, so links to them go on working. `409` (`name_taken`) when `to` is there already, `400` when it is inside `path` or too deep. |
| `DELETE /api/v1/spaces/{key}/folders?path=` | session or token | `pages:write` + `pages:delete` | Delete a folder with those below it. Its files go to the trash, `files_deleted` of them; restoring one brings its folder back. |
| `PUT /api/v1/spaces/{key}/files/{name}` | session or token | `pages:write` | Upload the request body as a file of the space, in `?folder=designs/2026` or outside any folder. A folder that is not there yet is made. Everything else is as for a file of a page. |
| `GET /api/v1/files/{fileId}` | session or token | `pages:read` | A file with every version, newest first, without the bytes, and `linked_from`: the pages that link to it, of those the caller can see. `404` for a deleted file and for a file of a deleted page. |
| `PATCH /api/v1/files/{fileId}` | session or token | `pages:write` | Rename a file (`name`) or move it within its space: `folder` for the space's own files, `page_id` to attach it to a page. Id and versions stay. The address of a page's file contains the page and the name, so links written with it stop working. `409` (`name_taken`) when the place has a file by that name. |
| `GET /api/v1/files/{fileId}/content` | session or token | `pages:read` | The bytes of one version, served as above: the latest, or `?version=N`. |
| `POST /api/v1/files/{fileId}/restore` | session or token | `pages:write` | Go back to `version` (optional `note`) by adding it as a new version with `restored_from`: nothing anybody downloaded changes. `201`, or `200` when that content already is the latest. |
| `DELETE /api/v1/files/{fileId}` | session or token | `pages:write` + `pages:delete` | Put a file with all its versions in the space's trash. Links to it stop working until it is restored. |
| `POST /api/v1/files/{fileId}/undelete` | session or token | `pages:write` | Take a file out of the trash. For whoever runs the space, or a writer who deleted it themselves. `409` when its name is taken or its page is deleted. |
| `GET /api/v1/spaces/{key}/trash` | session or token | `pages:read` | Deleted pages and files of a space, the newest 200 of each: `type`, `id`, `title`, `place`, `pages_below`, `deleted_at`, `deleted_by`. Only for those who may write in the space. |
| `DELETE /api/v1/trash/pages/{id}` | session | — | Delete a page in the trash for good, with the pages deleted with it, their history, comments and files. For people who run the space. |
| `DELETE /api/v1/trash/files/{fileId}` | session | — | Delete a file in the trash for good, with every version. For people who run the space. The bytes go with an hourly sweep unless another file holds the same content. |
| `GET /api/v1/watches` | session or token | `pages:read` | What the caller watches: `kind` (`page` or `space`), `page_id`, `space`, `title`. |
| `POST /api/v1/watches` | session or token | `pages:read` | Watch `{"page_id"}` or `{"space": "KEY"}`: `201`, or `200` if already watching. What somebody else does afterwards appears in the inbox — a page's changes as `page.updated` and new file versions as `file.version`; a space reports file versions only. A viewer may watch. |
| `DELETE /api/v1/watches` | session or token | `pages:read` | Stop watching the same body. |
| `POST /api/v1/pages/{id}/move` | session or token | `pages:write` + `pages:delete` | Move a page and everything below it to another space: `space`, and `parent_id` or `parent_path` in it (neither means top level). The caller must see both spaces. Content, versions, comments and pending reviews are untouched; a pair that would span two spaces is unpaired and listed in `unlinked_page_ids`. `409 conflict` while another actor holds a live claim in the subtree, when the target has a page at one of the paths or is archived, and while the source space uses one of the pages as its home, rules or decisions page. A move inside a space is `POST /api/v1/pages/{id}/place`, or a `PATCH` with `parent_id` or `path`. |
| `POST /api/v1/pages/{id}/restore` | session | — | Take a page out of the trash with everything deleted with it. For whoever runs the space, or a writer who deleted it themselves. `409 conflict` with `details.reason`: `path_taken`, `parent_deleted`, `parent_moved` or `parent_archived`; `{"relocate": true}` restores it at the top of the space instead. |
| `GET /api/v1/pages/{id}/backlinks` | session or token | `pages:read` | The pages whose text links to this one or to its files, up to 200, as `backlinks`. `subtree=true` asks about the page with everything below it, leaving out links from inside: what a deletion would break. Pages in spaces the caller cannot see are not listed. |
| `GET /api/v1/pages/{id}/tree` | session or token | `pages:read` | The subtree rooted at a page, nested. |
| `GET /api/v1/pages/{id}/collab` | session | — | Join the page's live editing session and stream it as server-sent events: `hello` (the document so far, who is present, whether the session holds the page), `update`, `awareness`, `participants`, `saved`, `status`, `reset`. Takes `client` (a UUID for this connection) and `y` (the Yjs client id). `403 forbidden` for any agent token; `409 conflict` when the session or the instance is full. |
| `POST /api/v1/pages/{id}/collab` | session | — | What a browser in the session sends, as JSON with a `kind`: `update`, `seed`, `awareness`, `resume`, `discard` or `save`. `save` publishes a version: `body`, `state_vector`, and optionally `title`, `summary`, `page_kind`, `parent_id` (`null` for the top level), `segment` (the last part of the address) and `note`. `discard` sets the draft aside, gives the page back and answers with `text_id`; `409 conflict` with `details.reason` `not_alone` while somebody else is in the session. Only from a connection that joined, as the person who joined — `404` otherwise. `409 conflict` while somebody else holds the page; `403` for a cursor that is not the sender's own. |
| `GET /api/v1/pages/{id}/versions` | session or token | `pages:read` | Revision history: version, author, content hash and timestamp, with `path`, `moved_from`, `note`, `origin` (`editor`, `autosave`, `api`, `import`, `restored`, `reverted`), `restored_from`, `lines_added` and `lines_removed`. These are `null` on versions written before they were recorded. |
| `GET /api/v1/pages/{id}/versions/{version}` | session or token | `pages:read` | One version of a page with its body. `404 not_found` for a version the page never had. |
| `POST /api/v1/pages/{id}/versions/{version}/restore` | session | — | Write the title, summary and body of an earlier version as a new version. Takes `current_version`, the newest version you saw. The page keeps its place in the tree. `403 forbidden` for any agent token: read the version and write its body under a claim instead. `409 stale_base` when the page has changed since, `409 conflict` while somebody else holds it, `400 validation` for the current version. |
| `GET /api/v1/pages/{id}/diff` | session or token | `pages:read` | The difference between two versions as hunks of numbered lines, with changed words marked inside rewritten lines. Takes `from` (0 means "before the page existed"), `to` (defaults to the current version) and `context` (0–50, default 3). `moved` gives the page's old and new path when it was moved between them. `coarse: true` when the versions are too far apart for a minimal diff. |
| `GET /api/v1/pages/{id}/review` | session or token | `pages:read` | Where a page stands with its reviewers: `baseline_version`, `pending`, the pending agent revisions, and the decisions recorded so far with their notes. |
| `POST /api/v1/pages/{id}/review` | session | — | Record a decision: `decision` (`accept`, `revert`, or `decline` for a page an agent created, which moves it to the trash, takes `pages:delete` and needs a `note`), `version` (the version you looked at) and an optional `note`. `403 forbidden` for any agent token. `409 stale_base` when the page has changed since, `409 conflict` when nothing is pending, when there is no baseline to revert to, or when somebody holds a claim on the page. |
| `GET /api/v1/spaces/{key}/reviews` | session or token | `pages:read` | The pages of a space with agent changes no person has looked at, most recently changed first, one entry per page with `revision_count`, `authors`, `lines_added` and `lines_removed`. |
| `GET /api/v1/spaces/{key}/changes` | session or token | `pages:read` | The change feed: every revision in the space, newest first, with its author and `review_status`. Takes `limit`, `author` (`user`, `agent`) and `before` — pass back `next_before` to page. |
| `GET /api/v1/pages/{id}/comments` | session or token | `pages:read` | The comment threads of a page with their replies. Takes `status` (`open`, `resolved`, `all`). Each thread's `anchor.state` says where it points now: `current` with `line_start`/`line_end`, `outdated`, or `page`. |
| `POST /api/v1/pages/{id}/comments` | session or token | `pages:write` | Open a thread: `body`, and either `block_index` (with `version`, counting the blocks of that version) or `quote` (a passage of the body identifying one paragraph), or neither for the page as a whole. `400 validation` for a quote found nowhere or in several paragraphs, or past 200 open threads; `429 rate_limited` past the per-actor message budget. |
| `POST /api/v1/comments/{id}/replies` | session or token | `pages:write` | Reply in a thread. `409 conflict` on a resolved thread, `400 validation` past 100 replies or 8 KB. |
| `PATCH /api/v1/comments/{id}` | session or token | `pages:write` | Resolve or reopen: `{ "resolved": true }`. `403 forbidden` for an agent token on a thread a person opened. |
| `DELETE /api/v1/comments/{id}` | session or token | `pages:write` | Remove a comment, and its replies if it opens a thread. Its author or a workspace administrator. |
| `GET /api/v1/spaces/{key}/comments` | session or token | `pages:read` | The comment threads of a space, newest first, each with its page. Takes `status` (default `open`) and `limit`. |
| `POST /api/v1/pages/{id}/link` | session or token | `pages:write` | Pair a technical page with a human one of the same space, or unpair them. |
| `GET /api/v1/pages/{id}/sections` | session or token | `pages:read` | The headings of a page with the name, level and size of each section, without the text. |
| `GET /api/v1/pages/{id}/sections/{section}` | session or token | `pages:read` | One section, from its heading to the next of the same level, with its own `section_hash`. `404` lists the names there are. |
| `PATCH /api/v1/pages/{id}/sections/{section}` | session or token | `pages:write` | Replace one section: `claim_id` (a claim on the page or on this section), `base_section_hash`, `body` from the heading on, optional `note`. `stale_base` only when this section has changed. An empty `body` removes it, and a claim on it ends. |
| `POST /api/v1/pages/{id}/claims` | session or token | `pages:write` | Take a claim on the page, or on a section of it. `201` when granted, `200` with `extended: true` when it extends a lease the caller already held, `409` when someone else holds it, the section it is inside, or one inside it. `404` when the page has no such section, with the names it has in `details`. |
| `GET /api/v1/pages/{id}/claims` | session or token | `pages:read` | The live claims on one page. |
| `PATCH /api/v1/claims/{claimId}` | session or token | `pages:write` | Heartbeat: extends a lease the caller holds. |
| `DELETE /api/v1/claims/{claimId}` | session or token | `pages:write` | Release a claim and delete its notes. Idempotent. `?force=true` is administrator-only. |
| `GET /api/v1/claims` | session or token | `pages:read` | The presence board: every live claim, with its notes and space. Takes `space`. |
| `POST /api/v1/pages/{id}/notes` | session or token | `pages:write` | Leave an ephemeral note on a claim the caller holds. |
| `GET /api/v1/pages/{id}/notes` | session or token | `pages:read` | The active notes on a page. |
| `POST /api/v1/pages/{id}/anchors` | session or token | `pages:write` | Anchor the page, or one of its sections, to a declaration or a line range. Resolves it against the repository first. |
| `GET /api/v1/pages/{id}/anchors` | session or token | `pages:read` | The anchors on one page, plus the space's `fallback_share`. |
| `GET /api/v1/pages/{id}/anchors/check` | session or token | `pages:read` | The anchor states the last check stored, without touching the repository. |
| `POST /api/v1/pages/{id}/anchors/check` | session or token | `pages:write` | Recompute every anchor on the page against the repository, within a read budget. Takes `ref`. |
| `POST /api/v1/spaces/{key}/anchors/check` | session or token | `pages:write` | Check every anchor of the space against the repository in one request. Takes `ref`, and `store: false` to answer without saving the states. `ok` is `true` only when the check finished and every anchor is `fresh`; `problems` lists the others with `page_title` and `page_url`. |
| `POST /api/v1/anchors/{anchorId}/confirm` | session or token | `pages:write` | Clear a flag after review, re-baselining the anchor onto what is there now. |
| `DELETE /api/v1/anchors/{anchorId}` | session or token | `pages:write` | Remove an anchor. |
| `GET /api/v1/audit` | admin session or token | `audit:read` | The audit log, newest first. Takes `action`, `target`, `since`, `until`, `actor_type`, `actor_id`, `limit`, and `group`: `main` leaves out page locks and single requests, others are one kind of event such as `signin`, `people`, `tokens` or `pages`. `before` with the id of the last entry gives the next ones. `format=csv` downloads everything that matches, up to 100 000 rows, and is recorded as `audit.exported`. Refused to a token limited to some spaces. |
| `GET /api/v1/search` | session or token | `pages:read` | Full-text search. Takes `q`, `space`, `limit`, `kind`; without `space`, every unarchived space the caller can see. Archived pages are left out unless `archived=true`. `partial` is `true` when no page has every word: the results then have some of them, or words spelled alike. `unreviewed` on a result says an agent changed the page and no person has reviewed it. `files` lists the files whose name has every word. |
| `GET /api/v1/export` | admin session | — | Every space of the organization as one ZIP, each laid out as `GET /api/v1/spaces/{key}/export` lays it out, with links between the spaces relative too. `_export.json` lists the spaces in it and, under `left_out`, those that are not, with the reason. Takes `format=md` and `files=latest`. `403` for an agent token and for anybody who is not an administrator. |
| `GET /api/v1/export/{id}` | session or token | `pages:read` | Export a page. Takes `format=md` or `format=html`. |

A browser session can call these endpoints too, but a request that changes
state must then come from the instance's own origin (`Origin` equal to
`BETTER_AUTH_URL`, or `Sec-Fetch-Site: same-origin`) and carry
`Content-Type: application/json`; anything else is `403 forbidden`. The one
exception is the import upload, which cannot be JSON: it takes
`multipart/form-data` and requires a matching `Origin` header outright, rather
than accepting `Sec-Fetch-Site` in its place. Requests with an agent token are
not affected.

All of them refuse to answer for a workspace other than the caller's own — and,
for a token limited to some spaces, for a space outside its list — with `404`
rather than `403` so the response does not confirm that a page exists
somewhere else. That check is written explicitly in each handler rather than
inferred from there being one workspace, so it does not have to be retrofitted
when there is more than one. Errors share one envelope:

```json
{ "error": { "code": "stale_base", "message": "…", "details": { } } }
```

The codes are `validation`, `not_found`, `conflict`, `stale_base`,
`forbidden`, `insufficient_scope`, `unauthenticated`, `invalid_token`,
`rate_limited`, `two_step_required` and `repository_unavailable`. A `repository_unavailable` carries
a fixed message only; git's own output, which the remote server writes, goes to
the server log. On the write path they mean
particular things: `conflict` is
"you have no claim here", `not_found` on a write is "your claim has expired or
been released", `forbidden` is "that claim belongs to someone else", and
`stale_base` is "the page moved under you". `repository_unavailable` is a `502`:
the space's source repository could not be reached or read, which is this
instance's dependency failing rather than anything wrong with the request.

## Webhooks

A space can send its news to one `https` address, set under **Settings → News in
a chat**. At most once a minute it gets a `POST` with everything since the last
one:

```json
{
  "text": "Payments\nAda Lovelace: changed the page “Refunds”\nhttps://wiki.example.com/spaces/PAY/pages/…",
  "space": { "key": "PAY", "name": "Payments" },
  "events": [
    {
      "event": "page.updated",
      "at": "2026-12-24T10:15:00.000Z",
      "by": { "type": "user", "name": "Ada Lovelace" },
      "title": "Refunds",
      "url": "https://wiki.example.com/spaces/PAY/pages/…"
    }
  ]
}
```

`text` is what a chat shows, in the language of whoever set it up; a program reads
`events`. The events are `page.created`, `page.updated`, `page.archived`,
`page.unarchived`, `page.deleted`, `page.restored`, `page.moved_to_space`,
`page.review_accepted`, `page.review_reverted`, `page.review_declined`,
`comment.opened`, `comment.replied`, `discussion.opened`, `discussion.resolved`
and `release.shipped`. Several saves of one page by one author are one event, at
the time of the last. One message carries up to 200 changes.

Any `2xx` counts as received; redirects are not followed. Otherwise the same news
is sent again after five minutes, for up to a day back, so a program may see an
event twice.

`X-Clewwiki-Signature` is `sha256=` and the hex HMAC-SHA256 of the
`X-Clewwiki-Timestamp` header, a dot and the raw body, with the signing key shown
when the address was saved:

```js
const expected = createHmac('sha256', key).update(`${timestamp}.${rawBody}`).digest('hex');
```

Compare in constant time, and refuse a timestamp more than a few minutes old.
