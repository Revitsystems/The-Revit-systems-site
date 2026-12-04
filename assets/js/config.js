const isLocalHost =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1";

window.host = "the-revit-systems-site-2p44.onrender.com";
window.localhost = "localhost:5000";
window.baseURL = isLocalHost
  ? `http://${window.localhost}`
  : `https://${window.host}`;
