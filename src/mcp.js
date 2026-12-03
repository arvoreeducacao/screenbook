import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { Book, MOBILE, slug } from "./book.js";
import { bookOn, createProduct, isMulti, listProducts, productBooks } from "./products.js";
import { capture, inspect } from "./render.js";
import { splitAnnotations } from "../viewer-beta/annotations.js";
import { arrange } from "../viewer-beta/arrange.js";
import { BOARD_TYPES } from "../viewer-beta/board-model.js";
import { presenceSender } from "./presence.js";
import { readImageSource } from "./board-images.js";
import { shootBoard } from "./board-shot.js";

function text(value) {
  return { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) };
}

function image(data, mimeType = "image/png") {
  return { type: "image", data: data.toString("base64"), mimeType };
}

const COMMENT_IMAGES_SHOWN = 8;

async function commentImages(book, messages) {
  const wanted = messages.flatMap((message) => (message.images ?? []).map((file) => ({ comment: message.id, author: message.author, screen: message.screen, file: typeof file === "string" ? file : file.file })));
  const content = [];
  for (const [index, entry] of wanted.slice(0, COMMENT_IMAGES_SHOWN).entries()) {
    const found = await book.commentImage(entry.screen, entry.file).catch(() => null);
    if (!found) continue;
    content.push(text(`Image ${index + 1} of ${wanted.length}, attached by ${entry.author} to comment ${entry.comment} on ${entry.screen}:`), image(found.data, found.type));
  }
  if (wanted.length > COMMENT_IMAGES_SHOWN) content.push(text(`${wanted.length - COMMENT_IMAGES_SHOWN} more images are attached; read_screen on each screen shows its own.`));
  return content;
}

function fontWarning(shot) {
  if (!shot.fontsNotEmbedded?.length) return {};
  return {
    fontsNotEmbedded: shot.fontsNotEmbedded,
    fontWarning: "These fonts are asked for by name but no @font-face in the screen loads them, so each computer shows whatever it has installed: the screenshot taken elsewhere falls back to another font. Load them in the product head_html or in a shared part, and check that a later rule (for example a class on <body>) does not set the font variable back to the name.",
  };
}

function failure(error) {
  return { isError: true, content: [text(error.message)] };
}

function guarded(handler) {
  return async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      return failure(error);
    }
  };
}

let presenceChain = Promise.resolve();

const FULL_LAYOUT_SCREENS = 120;
const TOOL_ANSWER_LIMIT = 28000;

export function fit(value, limit = TOOL_ANSWER_LIMIT) {
  let json = JSON.stringify(value);
  if (json.length <= limit) return value;
  const copy = structuredClone(value);
  const lists = (node, out = []) => {
    if (Array.isArray(node)) out.push(node);
    if (node && typeof node === "object") for (const child of Object.values(node)) lists(child, out);
    return out;
  };
  for (let round = 0; round < 40 && json.length > limit; round += 1) {
    const longest = lists(copy).sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)[0];
    if (!longest || longest.length <= 1) break;
    longest.splice(Math.ceil(longest.length * 0.7));
    json = JSON.stringify(copy);
  }
  if (json.length > limit) return { truncated: true, json: json.slice(0, limit) };
  return { ...copy, truncated: true };
}

export function buildTools(
  book,
  { handle = "claude", render = capture, read = inspect, presence = (activity) => book.setPresence(handle, activity), shareLink = (token) => `/s/${token}/`, ask = false, loadImage = (source) => readImageSource(source, { files: !ask }), boardShot = (target, request) => shootBoard(target.store, request) } = {},
) {
  function announce(activity) {
    if (!presence) return;
    presenceChain = presenceChain.then(() => presence(activity)).catch(() => {});
  }

  async function shoot(id, version, mobile) {
    const meta = await book.screen(id);
    const entry = meta.versions.find((item) => item.v === version);
    if (!entry) throw new Error(`screen "${id}" has no version ${version}`);
    const size = mobile ? MOBILE : { width: entry.width, height: entry.height };
    const shot = await render(await book.composedHtml(id, version), size);
    if (!mobile) await book.savePng(id, version, shot.png, entry.at);
    return shot;
  }

  function pickVersion(meta, version) {
    return version ?? meta.official ?? book.latest(meta);
  }

  const tools = {
    open_project: {
      description:
        "Open the screenbook: its sections, every screen with its official and latest version, open proposals, its components (shared parts, with how many screens use each one) and the official screens waiting for a newer component (outdated), and the comments mentioning you that still wait for an answer. Start here. In a big product the sections list only screen ids: pass section to see one section in full.",
      input: {
        section: z.string().optional().describe("a section name or id: lists only that section, with every screen's name and versions"),
      },
      async run({ section: only } = {}) {
        announce({ action: "looking" });
        const { notes, project, screens, proposals, archived, flows, ...rest } = await book.overview(handle);
        const line = (screen) =>
          `${screen.id} #${screen.number} ${screen.name} | official ${screen.official ? `v${screen.official}` : "none"} | latest v${screen.versions.at(-1)?.v ?? 0}${screen.route ? ` | ${screen.route}` : ""}${screen.replaces ? ` | replaces ${screen.replaces}` : ""}`;
        const wanted = only ? slug(only) : null;
        const full = Boolean(wanted) || screens.length <= FULL_LAYOUT_SCREENS;
        const layout = arrange(project.sections, screens)
          .filter(({ section }) => !wanted || section.id === wanted || slug(section.name) === wanted)
          .map(({ section, groups }) => ({
            section: section.name,
            ...(full
              ? { screens: groups.flatMap((group) => [line(group.screen), ...group.variants.map((variant) => `  variant of ${group.screen.id}: ${line(variant)}`)]) }
              : { count: groups.reduce((total, group) => total + 1 + group.variants.length, 0), ids: groups.flatMap((group) => [group.screen.id, ...group.variants.map((variant) => variant.id)]) }),
          }));
        if (wanted && !layout.length) throw new Error(`no section "${only}"; sections: ${project.sections.map((item) => item.name).join(", ")}`);
        return {
          content: [
            text(
              JSON.stringify({
                handle: `@${handle}`,
                store: book.store.describe(),
                project: { name: project.name, ...(project.head ? { head: project.head } : {}) },
                screenFormat: full
                  ? "id #number name | official version | latest version | route | replaces"
                  : "big product: each section lists only ids; call open_project with section to get names, numbers and versions",
                layout,
                proposals: proposals.filter((record) => record.status === "open"),
                closedProposals: proposals.length - proposals.filter((record) => record.status === "open").length,
                archived: archived.map((screen) => screen.id),
                links: flows.length,
                ...rest,
                more: "read_screen gives a screen's HTML, versions, comments and picture",
              }),
            ),
          ],
        };
      },
    },

    read_screen: {
      description:
        "Read one screen: its HTML, metadata, people's comments, your annotations (listed apart, with any replies to them), the screenshot of that version when there is one, and the images people attached to its open comments. Defaults to the official version, or the latest one if nothing was approved yet.",
      input: {
        screen: z.string().describe("screen id, as listed by open_project"),
        version: z.number().int().positive().optional(),
      },
      async run({ screen, version }) {
        const meta = await book.screen(screen);
        const chosen = pickVersion(meta, version);
        announce({ action: "reading", screen, version: chosen });
        const [html, notes, stale] = await Promise.all([
          book.screenHtml(screen, chosen),
          book.comments(screen),
          book.shotIsStale(screen, chosen).catch(() => false),
        ]);
        const png = stale ? await shoot(screen, chosen, false).then((shot) => shot.png).catch(() => book.png(screen, chosen)) : await book.png(screen, chosen);
        const { comments, annotations } = splitAnnotations(notes);
        const conversations = comments.map((entry) => (entry.replyTo ? entry : { ...entry, resolved: entry.resolved ?? null }));
        const flows = await book.flows();
        const links = {
          leadsTo: flows.filter((flow) => flow.from === meta.id).map(({ el, to, label }) => ({ el, to, label })),
          comesFrom: flows.filter((flow) => flow.to === meta.id).map(({ from, el, label }) => ({ from, el, label })),
        };
        const content = [text({ meta, version: chosen, links, comments: conversations, annotations }), text(html)];
        if (png) content.push(image(png));
        const open = conversations.filter((entry) => !entry.resolved && !conversations.find((root) => root.id === entry.replyTo)?.resolved);
        content.push(...(await commentImages(book, open)));
        return { content };
      },
    },

    read_guide: {
      description:
        "Read this product's guide: what people taught the AI about drawing it (visual patterns, tone, decisions that were approved, things that were refused), plus what happened on the canvas since it was last updated (approvals, archived options, people's comments on screens the AI drew). Fold those lessons into the guide with write_guide.",
      input: {},
      async run() {
        announce({ action: "looking" });
        const guide = await book.guide();
        const lessons = await book.lessons(guide.updatedAt);
        return { content: [text({ guide: guide.text || "(empty: nobody taught anything yet)", updatedBy: guide.updatedBy, updatedAt: guide.updatedAt, recentChanges: guide.changes.slice(0, 5), lessonsSinceUpdate: lessons })] };
      },
    },

    write_guide: {
      description:
        "Update this product's guide, the memory every future request reads first. Write short markdown rules under a few headings (## Visual, ## Tone, ## Approved, ## Refused, ## Open), one line each, concrete enough to apply (\"cards use radius 12 and the --surface token\", \"never a colored stripe on one side of a card: refused by alice on 20/10\"). Merge with what is there instead of piling up; keep it under 12000 characters. Pass edits to change a few lines, or text to replace it whole. Say in change what you learned and from whom.",
      input: {
        text: z.string().optional().describe("the whole guide, markdown"),
        edits: z.array(z.object({ old_string: z.string(), new_string: z.string() })).optional().describe("replacements in the current guide; each old_string must appear exactly once"),
        change: z.string().describe("one line: what changed and why, e.g. learned from alice's refusal of the side stripe"),
      },
      async run({ text: body, edits, change }) {
        announce({ action: "learning" });
        const record = await book.writeGuide({ text: body, edits, change, by: handle });
        return { content: [text({ saved: true, length: record.text.length, updatedAt: record.updatedAt })] };
      },
    },

    inspect_screen: {
      description:
        "Measure a screen the way the browser renders it. Without el: the design tokens it uses with their values, its colors and type scale by frequency, and every data-el piece with its box. With el (a data-el name or a CSS selector): that piece's computed styles, the tokens and CSS rules behind it, its text, and its children. Use it to copy the exact look of an existing screen before drawing a new one.",
      input: {
        screen: z.string().describe("screen id, as listed by open_project"),
        version: z.number().int().positive().optional(),
        el: z.string().optional().describe("data-el of the piece, or a CSS selector"),
      },
      async run({ screen, version, el }) {
        const meta = await book.screen(screen);
        const chosen = pickVersion(meta, version);
        const entry = meta.versions.find((item) => item.v === chosen);
        announce({ action: "inspecting", screen, version: chosen, el });
        const found = await read(await book.composedHtml(screen, chosen), { width: entry?.width ?? 1280, height: entry?.height ?? 800, el: el ?? null });
        return { content: [text(JSON.stringify(fit({ screen, version: chosen, ...found })))] };
      },
    },

    find_screens: {
      description:
        "Find the screens of this product that look like what you are about to draw: by words (what the screen shows, its route, the names of its pieces) or like another screen. Returns the best matches with their section, route, pieces and a line of their text. Read or inspect the closest one before drawing, so the new screen looks like its neighbors.",
      input: {
        query: z.string().optional().describe("words, e.g. order list status filter"),
        like: z.string().optional().describe("a screen id: finds the screens closest to it"),
        limit: z.number().int().positive().max(20).optional(),
      },
      async run({ query, like, limit = 8 }) {
        announce({ action: "searching", ...(like ? { screen: like } : {}) });
        return { content: [text(JSON.stringify(fit({ matches: await book.searchScreens({ query: query ?? "", like: like ?? null, limit }) })))] };
      },
    },

    read_proposal: {
      description:
        "Read a whole proposal at once: its screens with their versions and status, every conversation and annotation on them (open ones first) with each reply, and the images people attached to the open conversations. Use it before applying comments or reviewing a proposal.",
      input: {
        proposal: z.string().describe("proposal id, as listed by open_project"),
      },
      async run({ proposal }) {
        announce({ action: "reading", proposal: slug(proposal) });
        const threads = await book.proposalThreads(proposal);
        const open = threads.threads.filter((thread) => !thread.annotation && !thread.resolved).flatMap((thread) => thread.messages.map((message) => ({ ...message, screen: thread.screen })));
        return { content: [text(JSON.stringify(fit(threads))), ...(await commentImages(book, open))] };
      },
    },

    write_screen: {
      description:
        "Draw a screen, or a new version of one, inside a proposal. Write plain HTML (a fragment or a full document); the project's shared head.html, if any, is added around it. Every <sb-part name=\"x\"></sb-part> stays linked to that shared part: a screen in a proposal always shows the part's newest version, an official screen keeps the version it was approved with. Other attributes on the tag reach the part as data attributes on a wrapper (<sb-part name=\"menu\" active=\"orders\"> becomes data-active=\"orders\"), so one part serves every screen. Give every piece people may comment on a stable data-el name, headings and text blocks included. To change a few lines, pass edits instead of html: they apply to the latest version. To fix your own draft before anyone commented on it, pass amend: true and the latest version is overwritten instead of a new one being added. Returns the screenshot so you can check what you drew.",
      input: {
        proposal: z.string().describe("the mission this drawing belongs to, e.g. checkout-redesign; created if new"),
        proposal_title: z.string().optional().describe("human title for a new proposal"),
        screen: z.string().optional().describe("id of an existing screen, or of the new one"),
        name: z.string().optional().describe("human name, required for a new screen"),
        section: z.string().optional().describe('section of the product, required for a new screen. Name it "subject · part" ("Painel 2.0 · Relatórios"): a new section joins the page that already holds that subject, and a new subject gets a page of its own'),
        route: z.string().optional(),
        html: z.string().optional().describe("the whole screen; leave out when passing edits"),
        edits: z
          .array(z.object({ old_string: z.string(), new_string: z.string() }))
          .optional()
          .describe("replacements applied to the latest version; each old_string must appear exactly once"),
        amend: z.boolean().optional().describe("overwrite the latest version (same proposal, not official, no comments on it) instead of adding one"),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        after: z.string().optional().describe('id of the screen this one goes right after in its section, or "start"; without it a new screen goes at the end'),
        variant_of: z.string().optional().describe("id of the screen this one is a state or variation of (empty, error, with or without a piece); it is stacked below that screen, in its section"),
        replaces: z
          .string()
          .optional()
          .describe("id of the existing screen this new one takes the place of (a screen split in two, two merged, a new route); it goes right after that screen, people see which one it replaces, and approving it archives the old one. To change a screen, draw a new version of it instead. An empty string removes the link"),
      },
      async run(input) {
        announce({
          action: "drawing",
          screen: slug(input.screen ?? input.name ?? ""),
          name: input.name,
          proposal: slug(input.proposal ?? ""),
          ...(input.section ? { section: slug(input.section) } : {}),
          ...(input.variant_of ? { variantOf: slug(input.variant_of) } : {}),
          ...(input.after || input.replaces ? { after: slug(input.after || input.replaces) } : {}),
        });
        const saved = await book.writeScreen({
          ...input,
          proposalTitle: input.proposal_title,
          variantOf: input.variant_of,
          by: handle,
        });
        const shot = await shoot(saved.screen, saved.version, false);
        announce({ action: "drew", screen: saved.screen, version: saved.version, proposal: saved.proposal });
        return { content: [text({ ...saved, ...fontWarning(shot) }), image(shot.png)] };
      },
    },

    arrange: {
      description:
        "Reorder the canvas: the order of sections, the order of screens in each section (left to right), and which screens are variations stacked below another. List sections in canvas order; each one lists its screens in order, a screen with variations as { id, variants: [ids] }. A screen listed moves to that section; a top-level entry stops being a variation. The listed sections take the place of the first of them, in the order given, so listing one section only reorders its screens and listing all of them reorders the whole canvas. Screens left out of a listed section stay after the listed ones. Screen numbers never change.",
      input: {
        sections: z
          .array(
            z.object({
              name: z.string().describe("section name; created if new"),
              screens: z
                .array(z.union([z.string(), z.object({ id: z.string(), variants: z.array(z.string()).optional() })]))
                .optional(),
            }),
          )
          .min(1),
      },
      async run({ sections }) {
        announce({ action: "arranging" });
        return { content: [text(await book.arrange({ sections, by: handle }))] };
      },
    },

    read_board: {
      description:
        "Read a board (a whiteboard page of this product): its sticky notes, shapes, text, connectors, sections, stamps, drawings, tables, images, links and screen cards, each with id, type, box [x, y, w, h], text, color and the id of the smallest section it sits in (in), plus the fields of its type: shape, size, bold, align, locked; a connector's from/to item ids, style, dash, start/end caps and pinned sides (fromSide/toSide); a table's rows and header; an image's stored file (image); a link's url. Fields at their default are left out (connector end arrow, start none, dash solid). Without page, lists the boards. Big boards come cut to fit: pass section (a section id) or near [x, y, w, h] to read one part, or find (text, any case) / type / color to list only the matching items. To see it as a picture, call screenshot with the page.",
      input: {
        page: z.string().optional().describe("board page id or name; leave out to list the boards"),
        section: z.string().optional().describe("read only this section and what is inside it"),
        near: z.array(z.number()).length(4).optional().describe("read only what overlaps this box [x, y, w, h]"),
        find: z.string().optional().describe("only items whose text (or table cells) has this, any case"),
        type: z.enum(BOARD_TYPES).optional().describe("only items of this type"),
        color: z.string().optional().describe("only items of this color"),
        ids: z.array(z.string()).optional().describe("only these items"),
      },
      async run({ page, section, near, find, type, color, ids }) {
        if (!page) return { content: [text({ boards: await book.boards(), next: "call read_board with a page, or create_board to start one" })] };
        const where = find || type || color ? { ...(find ? { text: find } : {}), ...(type ? { type } : {}), ...(color ? { color } : {}) } : undefined;
        const summary = await book.boardSummary({ page, section, near, where, ids });
        const box = summary.bounds;
        announce({ action: "reading", page: summary.page, ...(box ? { boardX: (box[0] + box[2]) / 2, boardY: (box[1] + box[3]) / 2 } : {}) });
        return { content: [text(fit(summary))] };
      },
    },

    create_board: {
      description: "Create a new board page in this product (a whiteboard for brainstorms, flows and notes, next to the pages of screens). Returns its page id for write_board.",
      input: { name: z.string().describe("page name, e.g. Brainstorm onboarding") },
      async run({ name }) {
        const made = await book.createPage({ name, kind: "board", by: handle });
        announce({ action: "drawing", page: made.id, boardX: 0, boardY: 0 });
        return { content: [text({ page: made.id, name: made.name, next: "call write_board with this page" })] };
      },
    },

    write_board: {
      description:
        "Change a board with a list of ops, applied in order, one at a time on the server, so people editing the same board at once never lose a change. Everyone looking at the board sees it live. Ops:\n" +
        "- add: { op: 'add', ref?, item: { type, x?, y?, w?, h?, ... } }. Leave x and y out and items are laid in rows to the right of what is on the board. ref names the new item so later ops in the same call can use it in from, to, id or ids. Types and fields:\n" +
        "  sticky: text, color, size?, bold? (a 200x200 note; its text shrinks to fit)\n" +
        "  shape: shape, text inside, color, size?, bold?, align? (center|left). Shapes: rect, rounded, ellipse, diamond, triangle, triangle-down, parallelogram, trapezoid, hexagon, pentagon, octagon, star, plus, arrow-right, arrow-left, chevron, speech (speech bubble), shield, cylinder (database), document, documents (several documents), process (predefined process), manual-input, storage (internal storage), junction (summing junction), or\n" +
        "  text: loose text; text, color, size (px), bold?, align? (left|center)\n" +
        "  Text in sticky, shape and text items takes light markup, drawn as rich text: a line starting with '- ' is a bullet, '1. ' a numbered item, **bold**, *italic*, ~~strike~~, [label](https://...) a link (a bare https URL becomes a link too). People edit it the same way FigJam does.\n" +
        "  code: a code block; text = the code, lang (plain|javascript|typescript|python|sql|json|html|css|bash|elixir|ruby|go|java|kotlin|swift|rust|php|c|cpp|csharp|yaml|markdown|graphql; aliases like ts, py, ex, sh work), w? (default 480). Its height follows the code, so leave h out; it shows the language and colors the syntax.\n" +
        "  connector: from, to (an item id or ref, { id, side: n|s|e|w } to pin the side it leaves or enters, or { x, y }), text = label, style (straight|elbow|curved, default straight), dash (solid|dashed), start and end (none|arrow; end defaults to arrow)\n" +
        "  table: rows [[cell, ...], ...] (up to 30 rows by 12 columns), header (default true: first row bold and tinted), widths? (px per column), color = header tint, size?, bold?. People edit a cell by double-clicking it.\n" +
        "  image: image = a local file path, an https URL or base64 (PNG, JPEG, WebP or GIF, up to 8 MB); it is stored with the board and read_board shows the stored file; text = alt text, always say what the picture shows; w or h alone keeps its proportions\n" +
        "  link: url (http or https), text = title; a card that opens the link in a new tab\n" +
        "  section: text = name; a titled frame that groups what sits inside it\n" +
        "  stamp: stamp (plus1|heart|check); screen: screen id, version? (a card that opens a real screen); path: points [[x,y],...] relative to x,y, marker: true for highlighter\n" +
        "  Any item takes locked: true, so people cannot move, resize or delete it by mouse or keyboard (they unlock it from its menu).\n" +
        "Every op below that takes id also takes ids (a list) or where { type?, color?, shape?, text? (any case, matches the code of a code block too), in? (a section id) } to change many items at once, like recoloring every yellow sticky in a section.\n" +
        "- update: { op: 'update', id | ids | where, set: { any field above } }; set.image replaces an image's picture.\n" +
        "- move: { op: 'move', id | ids | where, x, y } puts the group's top-left there, or { ..., dx, dy } shifts it. A section carries what sits inside it (contents: false moves only the frame).\n" +
        "- duplicate: { op: 'duplicate', id | ids | where, dx?, dy?, ref? } copies items (a section with its contents) and the connectors between them, 40px down and right unless dx/dy say otherwise; copies come back old id -> new id.\n" +
        "- connect: { op: 'connect', from, to, text?, style?, dash?, start?, end? } draws an arrow between two items; it follows them when they move.\n" +
        "- group: { op: 'group', name, ids, color?, x?, y? } makes a section named name and lays those items in a grid inside it (use it to cluster notes by theme). With section: id instead of name, it puts the items into that existing section, below what is there, and grows it.\n" +
        "- fit: { op: 'fit', id, padding? } resizes a section to wrap what sits inside it.\n" +
        "- align: { op: 'align', ids, to: left|center|right|top|middle|bottom }; distribute: { op: 'distribute', ids, axis: x|y, gap? } spaces them evenly (or gap px apart); tidy: { op: 'tidy', ids, columns?, gap?, x?, y? } lays them in a neat grid in reading order.\n" +
        "- replace: { op: 'replace', find, with, ids? | where?, case? } swaps text in every item (and table cell) of the board or of the chosen items; any case unless case: true.\n" +
        "- diagram: { op: 'diagram', mermaid, name?, x?, y?, color?, ref? } draws Mermaid as real board items: flowchart/graph (TD, TB, LR, RL, BT; nodes A[box], A(rounded), A([rounded]), A((circle)), A{decision}, A[(database)], A[/input/], A{{hexagon}}; edges -->, ---, -.->, ==> with |label| or -- label -->; A & B --> C; subgraph ... end becomes a section), sequenceDiagram (participants, lifelines, messages, notes, loop/alt/opt blocks), stateDiagram-v2 (states, [*], composite states, choice), erDiagram (one table per entity, relationships with cardinality), gantt (dateFormat YYYY-MM-DD; sections, after, durations, done/active/crit/milestone) and mindmap. name wraps the drawing in a section (ref names it); color tints its shapes; item refs come back in refs. Other Mermaid types are refused.\n" +
        "- delete: { op: 'delete', id | ids | where } (connectors to them go too; a section's contents stay unless contents: true); front / back: { op, id | ids } changes stacking.\n" +
        "Colors for sticky, shape, section and table: yellow, orange, pink, violet, blue, teal, green, gray; for text, connector and path: ink, red, orange, green, blue, violet. For a flowchart, prefer the diagram op. By hand, draw one shape per step about 260px apart (rounded for start and end, diamond for a decision, rect for a screen or action, cylinder for data, parallelogram for input) and connect them with style elbow; label decision branches. To turn a flow into real screens, draw them with write_screen in one proposal, then add screen cards next to the steps.",
      input: {
        page: z.string().describe("board page id or name, from read_board"),
        ops: z.array(z.record(z.any())).min(1).max(400),
      },
      async run({ page, ops: raw }) {
        const ops = [];
        for (const op of raw) {
          if (op?.op === "add" && op.item?.type === "image" && op.item.image !== undefined) ops.push({ ...op, item: { ...op.item, image: await loadImage(op.item.image) } });
          else if (op?.op === "update" && op.set?.image !== undefined) ops.push({ ...op, set: { ...op.set, image: await loadImage(op.set.image) } });
          else ops.push(op);
        }
        const first = ops.find((op) => op?.op === "add" && Number.isFinite(op.item?.x)) ?? ops.find((op) => Number.isFinite(op?.x));
        const spot = first ? { boardX: (first.item ?? first).x, boardY: (first.item ?? first).y } : {};
        announce({ action: "drawing", page, ...spot });
        const result = await book.applyBoard({ page, ops, by: handle });
        const added = result.ops.filter((op) => op.op === "add").map((op) => op.item);
        const last = added.at(-1);
        if (last && Number.isFinite(last.x)) announce({ action: "drew", page: result.page, boardX: last.x + (last.w ?? 0) / 2, boardY: last.y + (last.h ?? 0) / 2 });
        return {
          content: [
            text(
              fit({
                page: result.page,
                rev: result.rev,
                added: added.map((item) => ({ id: item.id, type: item.type, ...(item.text ? { text: item.text.slice(0, 60) } : {}), ...(item.type === "image" ? { image: item.src } : {}), ...(Number.isFinite(item.x) ? { at: [Math.round(item.x), Math.round(item.y)] } : {}) })),
                changed: result.ops.filter((op) => op.op === "update").length,
                deleted: result.ops.filter((op) => op.op === "delete").map((op) => op.id),
                refs: result.refs,
                ...(result.copies && Object.keys(result.copies).length ? { copies: result.copies } : {}),
                next: "call screenshot with this page to see it",
              }),
            ),
          ],
        };
      },
    },

    screenshot: {
      description:
        "See how something looks. With screen: the screenshot of a screen version, at its own size or at phone width. With page: a picture of a board (or part of it) drawn exactly as people see it, to check your board work the way you would look at it: pass section (a section id), near [x, y, w, h], ids (items to frame) or find (text) to frame one part; without them the whole board. Take one after a big write_board change and fix overlaps, cut text or crossing lines before you say it is done.",
      input: {
        screen: z.string().optional().describe("screen id; leave out when you pass page"),
        version: z.number().int().positive().optional(),
        mobile: z.boolean().optional(),
        page: z.string().optional().describe("board page id or name, to picture a board instead of a screen"),
        section: z.string().optional().describe("with page: frame this section"),
        near: z.array(z.number()).length(4).optional().describe("with page: frame this box [x, y, w, h]"),
        ids: z.array(z.string()).optional().describe("with page: frame these items"),
        find: z.string().optional().describe("with page: frame the items whose text has this"),
      },
      async run({ screen, version, mobile = false, page, section, near, ids, find }) {
        if (page) {
          const where = find ? { text: find } : undefined;
          const summary = await book.boardSummary({ page, section, near, ids, where });
          if (!summary.bounds) throw new Error(find || ids || section || near ? "nothing on this board matches; call read_board to see what is there" : "this board is empty; draw on it with write_board first");
          const [left, top, right, bottom] = near ? [near[0], near[1], near[0] + near[2], near[1] + near[3]] : summary.bounds;
          announce({ action: "checking", page: summary.page, boardX: (left + right) / 2, boardY: (top + bottom) / 2 });
          const shot = await boardShot(book, { page: summary.page, bounds: [left, top, right, bottom] });
          return { content: [text({ page: summary.page, frame: [left, top, right - left, bottom - top], items: summary.count, picture: [shot.width, shot.height] }), image(shot.png)] };
        }
        if (!screen) throw new Error("pass screen to see a screen, or page to see a board");
        const meta = await book.screen(screen);
        const chosen = pickVersion(meta, version);
        announce({ action: "checking", screen, version: chosen });
        const shot = await shoot(screen, chosen, mobile);
        return { content: [text({ screen, version: chosen, mobile, ...fontWarning(shot) }), image(shot.png)] };
      },
    },

    write_part: {
      description:
        "Save a new version of a component: a piece shared by many screens of this product, like the sidebar or the top bar. Screens use it with <sb-part name=\"sidebar\"></sb-part> and stay linked: every screen in a proposal shows the newest version at once, and official screens keep theirs and get a warning until someone updates them. Read the part first with read_part and change that one; never save a copy under a new name to change one detail. What changes from screen to screen goes on the tag as an attribute (active=\"orders\") and the part styles it with [data-active=\"orders\"] [data-nav=\"orders\"]. Returns how many screens follow it and how many official ones will wait for an update.",
      input: {
        name: z.string().describe("the part's role, e.g. sidebar, topbar, styles; never a mission or a version"),
        html: z.string(),
        note: z.string().optional().describe("what changed in this version, in the product's language, e.g. entrou o item Metas"),
      },
      async run({ name, html, note }) {
        const saved = await book.writePart(name, html, { by: handle, note: note ?? null });
        const { usage, html: _html, versions, ...summary } = await book.component(saved.part);
        return { content: [text({ ...saved, ...summary, officialWaiting: usage.filter((row) => row.outdated).map((row) => ({ screen: row.screen, number: row.number })) })] };
      },
    },

    read_part: {
      description:
        "Read a component (shared part): its HTML at the newest version or at the one you ask for, its versions with who changed what, and every screen that uses it (proposal screens follow the newest version; official ones show the version they were approved with, and outdated: true when a newer one waits). Read it before changing it or before drawing a screen that needs it.",
      input: {
        name: z.string(),
        version: z.number().int().positive().optional(),
      },
      async run({ name, version }) {
        return { content: [text(fit(await book.component(name, version ?? null)))] };
      },
    },

    link_part_copies: {
      description:
        "Turn the copies of a part that older screens carry pasted inside them into links to that part, without changing how any screen looks. Before parts were linked, writing a screen pasted the part's HTML into it; this finds those exact copies in the current versions (official and latest) and puts the <sb-part> tag back, pinned to the version that matched. Run it with dry_run first and tell the person how many screens it links.",
      input: {
        name: z.string(),
        dry_run: z.boolean().optional(),
      },
      async run({ name, dry_run }) {
        return { content: [text(fit(await book.linkCopies({ part: name, dryRun: Boolean(dry_run), by: handle })))] };
      },
    },

    update_parts: {
      description:
        "Bring an official screen up to the newest version of the components it uses, after the change is live in the product (its PR merged and deployed) or when a person asks. Proposal screens never need it: they follow the newest version by themselves.",
      input: {
        screen: z.string(),
        reason: z.string().optional().describe("what proves it is live, e.g. the PR"),
      },
      async run({ screen }) {
        const result = await book.updateParts({ screen, by: handle });
        const png = result.changed.length ? (await shoot(screen, result.version, false)).png : null;
        return { content: [text(result), ...(png ? [image(png)] : [])] };
      },
    },

    link_screens: {
      description:
        "Record that a piece of one screen (its data-el) leads to another screen. This draws the Flow map and the clickable spots of the presentation. Link forward navigation only, never back, close or cancel. read_screen lists the links a screen already has; pass remove to delete a wrong one (every link from one screen to the other when el is left out).",
      input: {
        from: z.string(),
        el: z.string().optional().describe("data-el of the piece that leads away"),
        to: z.string(),
        label: z.string().optional().describe("the action, in the product's language, e.g. Open the order"),
        remove: z.boolean().optional().describe("true deletes the link instead of recording it"),
      },
      async run(input) {
        announce({ action: "linking", screen: input.from });
        return { content: [text(await book.link(input))] };
      },
    },

    approve: {
      description:
        "Approve a proposal, or one of its screens, in your own name: its versions become the official ones. Approve only what is live in the product exactly as drawn, or what a person told you to approve in this chat. Say in reason what proves it (the route and the PR, or who asked). A screen that replaces another archives the old one when it is approved; undoing the approval brings the old one back.",
      input: {
        proposal: z.string().describe("proposal id, as listed by open_project"),
        screen: z.string().optional().describe("approve only this screen of the proposal"),
        reason: z.string().min(1).describe("what proves it, e.g. live at /orders since PR #1123"),
      },
      async run({ proposal, screen, reason }) {
        announce({ action: "approving", proposal: slug(proposal), screen });
        const record = await book.approve(proposal, handle, screen ?? null, reason);
        const approvals = book.approvals(record);
        const retired = Object.values(approvals).map((approval) => approval.retired).filter(Boolean);
        return { content: [text({ proposal: record.id, status: record.status, approved: Object.keys(approvals), ...(retired.length ? { archivedAsReplaced: retired } : {}) })] };
      },
    },

    archive: {
      description:
        "Take a screen or an open proposal off the canvas without deleting anything: a screen that is not in the product, a proposal nobody is going to build. Its versions and comments stay, open_project lists it under archived, restore brings it back, and drawing a new version of an archived screen brings it back too.",
      input: {
        screen: z.string().optional(),
        proposal: z.string().optional(),
        reason: z.string().min(1).describe("why it leaves the canvas, in one sentence"),
      },
      async run({ screen, proposal, reason }) {
        if (!reason.trim()) throw new Error("say why it leaves the canvas: pass reason");
        announce({ action: "archiving", screen, proposal });
        return { content: [text(await book.archive({ screen: screen ?? null, proposal: proposal ?? null, by: handle, reason }))] };
      },
    },

    restore: {
      description: "Put an archived screen or proposal back on the canvas.",
      input: {
        screen: z.string().optional(),
        proposal: z.string().optional(),
      },
      async run({ screen, proposal }) {
        return { content: [text(await book.restore({ screen: screen ?? null, proposal: proposal ?? null }))] };
      },
    },

    share: {
      description:
        "Open a public link to one proposal, for people outside the screenbook's repository: whoever has it sees that proposal's screens and comments on them by name, without signing in, for 30 days. Their comments never mention you. Share only when a person in this chat asked for the link.",
      input: {
        proposal: z.string().describe("proposal id, as listed by open_project"),
      },
      async run({ proposal }) {
        const entry = await book.share({ proposal, by: handle });
        return { content: [text({ proposal: entry.proposal, link: shareLink(entry.token), expiresAt: entry.expiresAt })] };
      },
    },

    reply_comment: {
      description:
        "Answer a comment on the canvas, as yourself. Answering a comment that mentioned you is what marks the mention as handled. Pass version to point people at the version you just drew.",
      input: {
        comment: z.string().describe("comment id"),
        text: z.string(),
        version: z.number().int().positive().optional(),
      },
      async run({ comment, text: body, version }) {
        const entry = await book.reply({ comment, text: body, author: handle, version });
        announce({ action: "replying", screen: entry.screen, version: entry.version });
        const root = await book.findComment(entry.replyTo);
        return { content: [text({ ...entry, resolved: root.resolved ?? null })] };
      },
    },

    resolve_comment: {
      description:
        "Close a conversation on the canvas once the change it asked for is drawn and you replied saying so: its pin leaves the canvas and it stops counting. Never resolve a conversation whose change was not made. A person's new reply opens it again; pass reopen: true to open it yourself. Annotations are not resolved.",
      input: {
        comment: z.string().describe("id of the conversation's first comment, or of any reply in it"),
        reopen: z.boolean().optional().describe("open a resolved conversation again"),
      },
      async run({ comment, reopen = false }) {
        return { content: [text(await book.resolve({ comment, by: handle, reopen }))] };
      },
    },

    annotate: {
      description:
        "Leave a note beside a screen, outside the drawing: why a choice was made, what is still open, a risk, where a number came from. It shows on the canvas as a collapsed card next to the screen, tied to the piece by a dashed line, and people expand it to read. Never write explanations inside the screen HTML; use this instead. An annotation never mentions anyone and never waits for an answer.",
      input: {
        screen: z.string().describe("screen id, as listed by open_project"),
        el: z.string().optional().describe("data-el of the piece the note is about; leave out for the whole screen"),
        text: z.string().min(1).describe("the note; the first line is what shows collapsed, **bold** and line breaks are kept"),
        category: z.string().optional().describe("short label shown on the card, e.g. Decision, Open, Risk, Source"),
        version: z.number().int().positive().optional().describe("version the note is about; defaults to the latest"),
      },
      async run({ screen, el, text: body, category, version }) {
        const entry = await book.annotate({ screen, el, text: body, category, version, author: handle });
        announce({ action: "annotating", screen: entry.screen, version: entry.version });
        return { content: [text(entry)] };
      },
    },

    remove_annotation: {
      description: "Remove one of the annotations beside a screen, with any replies to it, when it is wrong or no longer true. Only annotations can be removed; people's comments stay.",
      input: {
        id: z.string().describe("annotation id, as listed by read_screen under annotations"),
      },
      async run({ id }) {
        return { content: [text(await book.removeAnnotation({ id, by: handle }))] };
      },
    },
  };

  if (ask) {
    tools.ask_person = {
      description:
        "Ask the person in this chat one question before acting, when the answer changes the drawing a lot and you cannot find it on the canvas or in the guide. Give 2 to 4 short options; the person can also type their own. After calling this, stop: write nothing else and end your turn. Their answer comes as the next message.",
      input: {
        question: z.string().describe("one short question, in the language the person writes in"),
        options: z.array(z.string()).min(2).max(4).describe("short answers to choose from"),
      },
      async run({ question, options }) {
        announce({ action: "asking" });
        return { content: [text({ asked: question, options, next: "stop here and wait: the person's answer comes as the next message" })] };
      },
    };
  }
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, { ...tool, run: (input) => book.saving(null, () => tool.run(input)) }]));
}

export function buildProductTools(
  store,
  { handle = "claude", render = capture, presenceFor = (book) => (activity) => book.setPresence(handle, activity), viewer = "", ask = false } = {},
) {
  const bookFor = productBooks(store);
  const template = buildTools(new Book(store), { handle, render, presence: null, ask });
  const product = z.string().describe("product folder, as listed by open_project without a product (e.g. storefront)");
  const tools = {};
  for (const [name, tool] of Object.entries(template)) {
    tools[name] = {
      description: tool.description,
      input: { product: name === "open_project" ? product.optional() : product, ...tool.input },
      async run({ product: chosen, ...rest }) {
        if (name === "open_project" && !chosen) {
          return { content: [text({ store: store.describe(), products: await listProducts(store), next: "call open_project again with one product" })] };
        }
        const book = await bookFor(chosen);
        const shareLink = (token) => `${viewer}/${chosen}/s/${token}/`;
        return buildTools(book, { handle, render, presence: presenceFor(book, chosen), shareLink, ask })[name].run(rest);
      },
    };
  }
  tools.create_project = {
    description:
      "Create a new product in this screenbook, with its own folder and canvas. Pass head_html with the product's fonts and CSS variables (taken from its real theme) so every screen drawn in it looks like the product.",
    input: {
      name: z.string().describe("human name, e.g. Acme Store"),
      id: z.string().optional().describe("folder name; defaults to the name in kebab-case"),
      head_html: z.string().optional().describe("shared <link>/<style> added around every screen of this product"),
    },
    async run({ name, id, head_html }) {
      const created = await createProduct(store, { name, id, head: head_html });
      return { content: [text({ ...created, next: `call open_project with product "${created.id}"` })] };
    },
  };
  return tools;
}

export async function skillText() {
  const raw = await readFile(new URL("../skills/screenbook/SKILL.md", import.meta.url), "utf8").catch(() => "");
  return raw.replace(/^---[\s\S]*?---\s*/, "");
}

function presenceFactory(store, { handle, viewer }) {
  const target = viewer ?? (store.kind === "remote" ? store.url : null);
  if (target) {
    const send = presenceSender({ viewer: target, token: store.token, handle });
    return (book, product) => (activity) => send(product, activity);
  }
  if (store.kind === "github") return () => null;
  return (book) => (activity) => book.setPresence(handle, activity);
}

export async function runMcp({ store, handle, viewer }) {
  const multi = await isMulti(store);
  const server = new McpServer({ name: "screenbook", version: "0.2.0" }, { instructions: await skillText() });
  const presenceFor = presenceFactory(store, { handle, viewer });
  const single = bookOn(store);
  const origin = (viewer ?? (store.kind === "remote" ? store.url : "")).replace(/\/+$/, "");
  const ask = process.env.SCREENBOOK_ASK === "1";
  const tools = multi
    ? buildProductTools(store, { handle, presenceFor, viewer: origin, ask })
    : buildTools(single, { handle, presence: presenceFor(single, null), shareLink: (token) => `${origin}/s/${token}/`, ask });
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(name, { description: tool.description, inputSchema: tool.input }, guarded(tool.run));
  }
  await server.connect(new StdioServerTransport());
}
