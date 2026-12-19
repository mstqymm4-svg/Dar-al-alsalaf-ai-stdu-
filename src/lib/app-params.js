const isNode = typeof window === 'undefined';
/** @type {Storage} */
const storage = isNode
  ? /** @type {any} */ ({
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    })
  : window.localStorage;

const toSnakeCase = (str) => {
  return str.replace(/([A-Z])/g, '_$1').toLowerCase();
};

const getAppParamValue = (paramName, { defaultValue = undefined, removeFromUrl = false } = {}) => {
  if (isNode) {
    return defaultValue;
  }
  const storageKey = `dau_param_${toSnakeCase(paramName)}`;
  const urlParams = new URLSearchParams(window.location.search);
  const searchParam = urlParams.get(paramName);
  if (removeFromUrl) {
    urlParams.delete(paramName);
    const newUrl = `${window.location.pathname}${urlParams.toString() ? `?${urlParams.toString()}` : ""}${window.location.hash}`;
    window.history.replaceState({}, document.title, newUrl);
  }
  if (searchParam) {
    storage.setItem(storageKey, searchParam);
    return searchParam;
  }
  if (defaultValue) {
    storage.setItem(storageKey, defaultValue);
    return defaultValue;
  }
  const storedValue = storage.getItem(storageKey);
  if (storedValue) {
    return storedValue;
  }
  return null;
};

const getAppParams = () => {
  if (getAppParamValue("clear_access_token") === 'true') {
    storage.removeItem('dau_param_access_token');
    storage.removeItem('dau_session_token');
    storage.removeItem('token');
  }
  const env = /** @type {any} */ (import.meta).env || {};
  return {
    appId: getAppParamValue("app_id", { defaultValue: env.VITE_APP_ID || 'dar-al-tawhid' }),
    token: getAppParamValue("access_token", { removeFromUrl: true }),
    fromUrl: getAppParamValue("from_url", { defaultValue: isNode ? '' : window.location.href }),
    appBaseUrl: getAppParamValue("app_base_url", { defaultValue: env.VITE_API_BASE_URL }),
  };
};

export const appParams = {
  ...getAppParams(),
};
