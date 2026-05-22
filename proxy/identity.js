const {
  USER_ID_COOKIE_NAME,
  USER_ROLE_COOKIE_NAME,
} = require('../constants');

function parseCookieHeader(cookieHeader) {
  if (!cookieHeader) {
    return {};
  }

  return cookieHeader.split(';').reduce((cookies, pair) => {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex === -1) {
      return cookies;
    }

    const key = pair.slice(0, separatorIndex).trim();
    const value = pair.slice(separatorIndex + 1).trim();

    if (key) {
      cookies[key] = decodeURIComponent(value);
    }

    return cookies;
  }, {});
}

function getIdentityHeaders(cookieHeader) {
  const cookies = parseCookieHeader(cookieHeader);
  const userId = cookies[USER_ID_COOKIE_NAME];
  const role = cookies[USER_ROLE_COOKIE_NAME];

  if (!userId) {
    return {};
  }

  return {
    'x-user-id': userId,
    'x-user-role': role || (userId.toLowerCase() === 'admin' ? 'admin' : 'user'),
  };
}

function buildUpstreamHeaders(reqHeaders) {
  return {
    ...reqHeaders,
    ...getIdentityHeaders(reqHeaders.cookie),
  };
}

function applyIdentityHeadersToProxyRequest(proxyReq, cookieHeader) {
  const identityHeaders = getIdentityHeaders(cookieHeader);
  for (const [key, value] of Object.entries(identityHeaders)) {
    proxyReq.setHeader(key, value);
  }
}

module.exports = {
  buildUpstreamHeaders,
  applyIdentityHeadersToProxyRequest,
};
