import "../../site/landing/base.css";
import "./style.css";
import { importFromUnity } from "./import";
import { setUpSettings } from "./settings";

await importFromUnity();
setUpSettings();
const request = new URLSearchParams(location.search);
if (request.get("mode") === "replay") (await import("./replay")).start(request);
else if (request.get("mode") === "learn") (await import("./learn")).start(request);
else if (request.get("mode") === "puzzle") (await import("./daily-puzzle")).start();
else (await import("./play")).start(request);
