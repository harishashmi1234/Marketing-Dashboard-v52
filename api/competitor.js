// api/competitor.js
// Vercel Serverless Function — live competitor intelligence from FREE, no-key, no-permission sources.
//   • News   — Google News search for the competitor (what they're announcing/doing)
//   • Videos — the competitor's YouTube uploads (what content they push)
//
//   GET /api/competitor?name=<brand>[&youtube=<handle|@handle|channelId|url>][&limit=8]
//   Response: { ok, name, channelId, news:[{title,source,url,publishedAt}], videos:[{title,url,publishedAt}] }
//
// Ad creatives are intentionally handled in the UI via public Ad Library deep links (the Ad Library
// API needs special app approval), so this endpoint never requires Meta permissions.

const news = require('./news.js');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; GSL-Mirror/1.0)' };

function decode(s) {
  return String(s == null ? '' : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
}

// Resolve a YouTube handle / URL / channelId to a UC… channel id.
async function resolveChannelId(input) {
  if (!input) return '';
  input = String(input).trim();
  if (/^UC[\w-]{20,}$/.test(input)) return input;
  const direct = input.match(/channel\/(UC[\w-]+)/);
  if (direct) return direct[1];
  let url;
  if (/^https?:\/\//.test(input)) url = input;
  else url = 'https://www.youtube.com/@' + input.replace(/^@/, '');
  try {
    const page = await (await fetch(url, { headers: UA })).text();
    const m = page.match(/"channelId":"(UC[\w-]+)"/) || page.match(/channel\/(UC[\w-]+)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

async function fetchVideos(channelId, cap) {
  if (!channelId) return [];
  try {
    const xml = await (await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channelId, { headers: UA })).text();
    const out = [];
    const re = /<entry>([\s\S]*?)<\/entry>/g;
    let m;
    while ((m = re.exec(xml)) && out.length < (cap || 8)) {
      const b = m[1];
      const vid = (b.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1] || '';
      const title = decode((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
      const published = (b.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
      if (!vid || !title) continue;
      out.push({ title, url: 'https://www.youtube.com/watch?v=' + vid, publishedAt: published });
    }
    return out;
  } catch (e) { return []; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
  const q = (req.query) || {};
  const name = (q.name || '').toString().trim();
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 8, 1), 20);
  if (!name) { res.status(200).json({ ok: false, error: 'Pass ?name=<competitor>', news: [], videos: [] }); return; }

  try {
    const channelId = q.youtube ? await resolveChannelId(q.youtube) : '';
    const [newsItems, videos] = await Promise.all([
      news.fetchNews([{ cat: 'News', q: '"' + name + '"' }], { limit, perTopic: limit }).catch(() => []),
      fetchVideos(channelId, limit).catch(() => [])
    ]);
    res.status(200).json({
      ok: true, name, channelId,
      news: newsItems.map((it) => ({ title: it.title, source: it.source, url: it.url, publishedAt: it.publishedAt })),
      videos
    });
  } catch (e) {
    res.status(200).json({ ok: false, error: String(e && e.message ? e.message : e), news: [], videos: [] });
  }
};

module.exports._test = { resolveChannelId, fetchVideos, decode };
