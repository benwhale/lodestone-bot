// FFXIV Lodestone Topics -> Discord webhook
// Run by GitHub Actions on a schedule. Needs Node 18+ (built-in fetch), no dependencies.
//
//   node bot.mjs            check the feed, post anything new, update seen.json
//   node bot.mjs --dry-run  show what the filter would post or skip; posts nothing

import { readFile, writeFile } from "node:fs/promises";

const FEED_URL = "https://eu.finalfantasyxiv.com/lodestone/news/topics.xml";
const SEEN_FILE = new URL("./seen.json", import.meta.url);

// Anything whose title contains one of these (case-insensitive) is skipped.
// Everything else is posted, so new event names get through without updating the list.
export const EXCLUDE = [
  // PvP
  "PvP", "Crystalline Conflict", "Crucible", "Rise of the Wolves",
  // Livestream shows
  "Duty Commenced", "Unending Journey",
  // Mog Station / store
  "Optional Item", "Sale", "Digital Upgrade", "Collaboration Items",
  // Merch & music
  "Merchandise", "Vinyl", "Album", "Soundtrack", "Arrangement", "TUBBZ",
  "Collectible", "Mixer", "Available for Pre-order",
  // Real-world events, streams & social campaigns
  "Fan Festival", "Comic Con", "PAX", "Tokyo Game Show", "Symphony",
  "Twitch", "Screenshot Campaign", "Social Campaign",
];

export function shouldPost(title) {
  const t = title.toLowerCase();
  return !EXCLUDE.some((word) => t.includes(word.toLowerCase()));
}

// --- Feed parsing (handles both RSS <item> and Atom <entry>) -----------------

const ENTITIES = {
  lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", times: "×",
  eacute: "é", trade: "™", reg: "®", copy: "©",
};

// &amp; is decoded last so double-escaped text (&amp;nbsp;) only goes down one level per call.
const decode = (s = "") =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name) => (name.toLowerCase() === "amp" ? m : ENTITIES[name] ?? m))
    .replace(/&amp;/g, "&");

const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]).trim() : "";
};

export function parseFeed(xml) {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  return blocks.map((b) => {
    // Atom entries have several <link>s: rel="alternate" is the article, rel="enclosure" the banner.
    const links = [...b.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => ({
      rel: (m[1].match(/rel="([^"]+)"/i) || [, "alternate"])[1],
      href: decode((m[1].match(/href="([^"]+)"/i) || [, ""])[1]),
    }));
    const url = links.find((l) => l.rel === "alternate" && l.href)?.href || tag(b, "link");
    const body = tag(b, "summary") || tag(b, "description") || tag(b, "content");
    const img =
      links.find((l) => l.rel === "enclosure" && l.href)?.href ||
      (body.match(/<img[^>]+src="([^"]+)"/i) || [])[1];
    const text = decode(body.replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    return {
      id: tag(b, "id") || tag(b, "guid") || url,
      title: tag(b, "title"),
      url,
      date: tag(b, "published") || tag(b, "pubDate") || tag(b, "updated"),
      image: img || null,
      summary: text.length > 280 ? text.slice(0, 277).trimEnd() + "…" : text,
    };
  });
}

// --- Discord -----------------------------------------------------------------

async function postToDiscord(webhookUrl, item) {
  const embed = {
    title: item.title.slice(0, 256),
    url: item.url,
    description: item.summary || undefined,
    color: 0x2b5fa5,
    footer: { text: "The Lodestone · Topics" },
    timestamp: item.date ? new Date(item.date).toISOString() : undefined,
    image: item.image ? { url: item.image } : undefined,
  };
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "The Lodestone", embeds: [embed] }),
  });
  if (res.status === 429) {
    const { retry_after = 2 } = await res.json().catch(() => ({}));
    await new Promise((r) => setTimeout(r, retry_after * 1000));
    return postToDiscord(webhookUrl, item);
  }
  if (!res.ok) throw new Error(`Discord rejected post: ${res.status} ${await res.text()}`);
}

// --- Main --------------------------------------------------------------------

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const res = await fetch(FEED_URL, { headers: { "User-Agent": "lodestone-discord-bot" } });
  if (!res.ok) throw new Error(`Feed fetch failed: ${res.status}`);
  const items = parseFeed(await res.text());
  if (!items.length) throw new Error("Feed parsed to zero items; has the format changed?");

  if (dryRun) {
    for (const i of items) console.log(`${shouldPost(i.title) ? "POST" : "skip"}  ${i.title}`);
    return;
  }

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) throw new Error("DISCORD_WEBHOOK_URL is not set");

  let stored = null;
  try { stored = JSON.parse(await readFile(SEEN_FILE, "utf8")); } catch {}

  // First run: remember what's already there instead of dumping ~20 old posts.
  if (!stored) {
    await writeFile(SEEN_FILE, JSON.stringify(items.map((i) => i.id), null, 2) + "\n");
    console.log(`First run: remembered ${items.length} existing posts, posted nothing.`);
    return;
  }

  const seen = new Set(stored);
  const fresh = items.filter((i) => !seen.has(i.id)).reverse(); // oldest first
  for (const item of fresh) {
    if (shouldPost(item.title)) {
      await postToDiscord(webhook, item);
      console.log(`Posted: ${item.title}`);
    } else {
      console.log(`Skipped: ${item.title}`);
    }
    seen.add(item.id); // only marked seen once handled, so a failed post retries next run
    await writeFile(SEEN_FILE, JSON.stringify([...seen].slice(-300), null, 2) + "\n");
  }
  if (!fresh.length) console.log("Nothing new.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
