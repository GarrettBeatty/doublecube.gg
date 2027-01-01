import "../../site/landing/base.css";
import "./style.css";
import { setUpSettings } from "./settings";

setUpSettings();
const request = new URLSearchParams(location.search);
if (request.get("mode") === "replay") (await import("./replay")).start(request);
else (await import("./play")).start(request);
