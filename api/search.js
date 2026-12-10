const NEWS_RSS_URL = "https://news.google.com/rss/search";
const WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php";
const WIKIDATA_API_URL = "https://www.wikidata.org/w/api.php";
const REQUEST_TIMEOUT_MS = 10000;

function decodeXml(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function plainText(value) {
  return decodeXml(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function xmlTag(item, name) {
  const match = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return match?.[1] || "";
}

function sourceUrl(item) {
  const match = item.match(/<source\b[^>]*\burl=["']([^"']+)["']/i);
  if (!match) return "";
  try {
    const url = new URL(decodeXml(match[1]));
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function parseNewsRss(xml) {
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)]
    .slice(0, 5)
    .flatMap(([, item]) => {
      try {
        const url = new URL(plainText(xmlTag(item, "link")));
        if (!["http:", "https:"].includes(url.protocol)) return [];

        const publisherUrl = sourceUrl(item);
        const date = plainText(xmlTag(item, "pubDate"));
        const description = plainText(xmlTag(item, "description"));
        return [{
          title: plainText(xmlTag(item, "title")).slice(0, 300),
          url: url.href,
          domain: publisherUrl ? new URL(publisherUrl).hostname : url.hostname,
          description: [description, date && `Published: ${date}`].filter(Boolean).join(" — ").slice(0, 1000)
        }];
      } catch {
        return [];
      }
    });
}

async function fetchText(url, userAgent = "Badeel/1.0 (school project)") {
  const response = await fetch(url, {
    headers: { Accept: "application/json, application/rss+xml, application/xml, text/xml", "User-Agent": userAgent },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Upstream request failed with ${response.status}`);
  return response;
}

async function searchNews(query) {
  const url = new URL(NEWS_RSS_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "en-US");
  url.searchParams.set("gl", "US");
  url.searchParams.set("ceid", "US:en");
  const response = await fetchText(url);
  return parseNewsRss(await response.text());
}

async function searchWikipedia(query) {
  const url = new URL(WIKIPEDIA_API_URL);
  url.search = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "3",
    format: "json"
  });
  const response = await fetchText(url);
  const payload = await response.json();

  return (payload.query?.search || []).map((page) => {
    const title = plainText(page.title);
    return {
      title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
      domain: "en.wikipedia.org",
      description: plainText(page.snippet).slice(0, 1000)
    };
  });
}

async function searchWikidata(query) {
  const searchUrl = new URL(WIKIDATA_API_URL);
  searchUrl.search = new URLSearchParams({
    action: "wbsearchentities",
    search: query,
    language: "en",
    format: "json",
    limit: "3"
  });
  const searchResponse = await fetchText(searchUrl, "Badeel/1.0 (school project; Wikidata lookup)");
  const matches = (await searchResponse.json()).search || [];
  const ids = matches.map((item) => item.id).filter((id) => /^Q\d+$/.test(id));
  if (!ids.length) return [];

  const entitiesUrl = new URL(WIKIDATA_API_URL);
  entitiesUrl.search = new URLSearchParams({
    action: "wbgetentities",
    ids: ids.join("|"),
    props: "labels|descriptions|claims",
    languages: "en",
    format: "json"
  });
  const entitiesResponse = await fetchText(entitiesUrl, "Badeel/1.0 (school project; Wikidata lookup)");
  const entities = (await entitiesResponse.json()).entities || {};
  const parentIds = new Set();
  const relationsByEntity = {};

  Object.entries(entities).forEach(([id, entity]) => {
    const relations = [
      ["P127", "Owned by"],
      ["P749", "Parent organization"],
      ["P176", "Manufacturer"]
    ].flatMap(([property, label]) => {
      const values = entity.claims?.[property] || [];
      return values.flatMap((claim) => {
        const parentId = claim.mainsnak?.datavalue?.value?.id;
        if (!parentId) return [];
        parentIds.add(parentId);
        return [{ label, id: parentId }];
      });
    });
    relationsByEntity[id] = relations;
  });

  let parentEntities = {};
  if (parentIds.size) {
    const parentsUrl = new URL(WIKIDATA_API_URL);
    parentsUrl.search = new URLSearchParams({
      action: "wbgetentities",
      ids: [...parentIds].slice(0, 20).join("|"),
      props: "labels",
      languages: "en",
      format: "json"
    });
    const parentsResponse = await fetchText(parentsUrl, "Badeel/1.0 (school project; Wikidata lookup)");
    parentEntities = (await parentsResponse.json()).entities || {};
  }

  return ids.flatMap((id) => {
    const entity = entities[id];
    if (!entity) return [];
    const label = entity.labels?.en?.value || id;
    const description = entity.descriptions?.en?.value || "";
    const relations = (relationsByEntity[id] || []).map(({ label: relation, id: parentId }) => {
      const parent = parentEntities[parentId]?.labels?.en?.value || parentId;
      return `${relation}: ${parent}`;
    });
    return [{
      title: `${label} — possible Wikidata match`,
      url: `https://www.wikidata.org/wiki/${id}`,
      domain: "www.wikidata.org",
      description: [description, ...relations].filter(Boolean).join(". ").slice(0, 1000)
    }];
  });
}

function normalizeText(value) {
  return value.toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function findBoycottEvidence(query, results) {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return [];

  return results.filter((item) => {
    const text = normalizeText(`${item.title} ${item.description}`);
    return ` ${text} `.includes(` ${normalizedQuery} `)
      && /\bboycott(?:s|ed|ing)?\b/i.test(text);
  });
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({ error: "Method not allowed." });
  }

  const query = new URL(request.url, "http://localhost").searchParams.get("q")?.trim();
  if (!query || query.length < 2 || query.length > 120) {
    return response.status(400).json({ error: "Enter a search term between 2 and 120 characters." });
  }

  const [boycott, companyNews, companyWikipedia, companyWikidata, alternatives] = await Promise.allSettled([
    searchNews(`"${query}" boycott campaign reason`),
    searchNews(`"${query}" company parent brand manufacturer`),
    searchWikipedia(`${query} company brand manufacturer parent company`),
    searchWikidata(query),
    searchNews(`alternatives to "${query}" product`)
  ]);
  const toSection = (outcome) => outcome.status === "fulfilled"
    ? { results: outcome.value }
    : { results: [], error: "تعذر الحصول على نتائج لهذا القسم حالياً." };
  const companyResults = [companyNews, companyWikipedia, companyWikidata]
    .filter((outcome) => outcome.status === "fulfilled")
    .flatMap((outcome) => outcome.value)
    .slice(0, 10);
  const boycottEvidence = boycott.status === "fulfilled"
    ? findBoycottEvidence(query, boycott.value)
    : [];
  const data = {
    boycott: {
      results: boycottEvidence,
      status: boycott.status === "rejected" ? "unknown"
        : boycottEvidence.length ? "reports_found" : "no_reports_found",
      ...(boycott.status === "rejected"
        ? { error: "تعذر الحصول على نتائج لهذا القسم حالياً." }
        : {})
    },
    company: companyResults.length
      ? { results: companyResults }
      : { results: [], error: "تعذر الحصول على نتائج لهذا القسم حالياً." },
    alternatives: toSection(alternatives)
  };
  const outcomes = [boycott, companyNews, companyWikipedia, companyWikidata, alternatives];

  if (outcomes.every((outcome) => outcome.status === "rejected")) {
    return response.status(502).json({ error: "تعذر الاتصال بمصادر البحث. حاول مرة أخرى لاحقاً." });
  }

  return response.status(200).json(data);
};
