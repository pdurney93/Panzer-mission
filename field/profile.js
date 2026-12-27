const key = "iron-front.geometry.v1";
export function metricProfile(search, storage) {
  const query = new URLSearchParams(search).get("metricGeometry");
  if (query === "1" || query === "0") return query === "1";
  try {
    const choice = storage.getItem(key);
    if (choice === "0" || choice === "1") return choice === "1";
    return !storage.getItem("iron-front.save.v1") && !storage.getItem("iron-front.campaign.v1");
  } catch {
    return true;
  }
}

export function switchProfile(metric) {
  const url = new URL(location.href);
  const value = metric ? "1" : "0";
  try { localStorage.setItem(key, value); } catch { /* URL still works */ }
  url.searchParams.set("metricGeometry", value);
  location.assign(url.href);
}
