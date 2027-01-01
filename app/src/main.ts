import "../../site/landing/base.css";
import "./style.css";
import { importFromUnity } from "./import";
import { followMatches } from "./online/news";
import { readLink } from "./online/links";
import { setUpSettings } from "./settings";

await importFromUnity();
setUpSettings();
const request = new URLSearchParams(location.search);
const link = readLink(location.pathname);
followMatches();
if (link || request.get("mode") === "friend") await (await import("./online/start")).start(request, link);
else if (request.get("mode") === "replay") (await import("./replay")).start(request);
else if (request.get("mode") === "learn") (await import("./learn")).start(request);
else if (request.get("mode") === "puzzle") (await import("./daily-puzzle")).start();
else (await import("./play")).start(request);
