import { handleWeatherRequest } from "./core.mjs";

export default {
  fetch(request, env) {
    return handleWeatherRequest(request, env);
  }
};
