// O mapa inteiro, num arquivo que só baixa quando alguém vai marcar um lugar.
import "maplibre-gl/dist/maplibre-gl.css";
import { AttributionControl, Map as Mapa, NavigationControl, setWorkerUrl } from "maplibre-gl";
import motor from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(new URL(motor, location.href).href);

export { AttributionControl, Mapa, NavigationControl };
