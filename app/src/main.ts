import "../../site/landing/base.css";
import "./style.css";
import { importFromUnity } from "./import";
import { followMatches } from "./online/news";
import { currentLink } from "./online/links";
import { endSearch, goOnSearching } from "./online/search";
import { setUpSettings, SITE } from "./settings";
import { setUpSiteLinks } from "./site-links";

await importFromUnity();
setUpSettings();
setUpSiteLinks();
const request = new URLSearchParams(location.search);
const link = currentLink();
followMatches();
// A search for an opponent goes on beside everything but another online match.
if (link?.number === 0 || request.get("mode") === "friend") endSearch();
else goOnSearching();
if (link || request.get("mode") === "friend" || request.get("mode") === "opponent") await (await import("./online/start")).start(request, link);
else if (request.get("mode") === "computer" && (await (await import("./online/start")).startAgainstComputer(request))) { /* On the server, so that the match has a link. */ }
else if (location.pathname.startsWith("/a/") || request.get("mode") === "replay" || request.get("mode") === "analyze") (await import("./analyze")).start(request);
else if (request.get("mode") === "learn") (await import("./learn")).start(request);
else if (request.get("mode") === "puzzle") (await import("./daily-puzzle")).start();
else if (request.get("mode") === "settings") location.replace(`${SITE}/profile#settings`); // For older links
else (await import("./play")).start(request);
