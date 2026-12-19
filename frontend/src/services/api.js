const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "");

function requireApi() {
  if (!apiBaseUrl) {
    throw new Error(
      "The backend API is not configured. Set VITE_API_BASE_URL."
    );
  }
  return apiBaseUrl;
}

async function apiRequest(path, { accessToken, method = "GET", body, signal } = {}) {
  const baseUrl = requireApi();
  const headers = { Accept: "application/json" };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text };
    }
  }

  if (!response.ok) {
    const error = new Error(
      payload?.message ||
        `The request failed (HTTP ${response.status}).`
    );
    error.status = response.status;
    throw error;
  }

  return payload;
}

export function getCollectionCentre(accessToken, centreId, options = {}) {
  return apiRequest(`/collection-centres/${encodeURIComponent(centreId)}`, {
    accessToken,
    ...options,
  });
}

export function getMyCollectionCentre(accessToken, options = {}) {
  return apiRequest("/collection-centres/me", {
    accessToken,
    ...options,
  });
}

export function getUserProfile(accessToken, options = {}) {
  return apiRequest("/user-profile", {
    accessToken,
    ...options,
  });
}

export function saveUserProfileRole(accessToken, role, options = {}) {
  return apiRequest("/user-profile/role", {
    accessToken,
    method: "POST",
    body: { role },
    ...options,
  });
}

export function updateCollectionCentreProfile(
  accessToken,
  centreId,
  profile,
  options = {}
) {
  return apiRequest(
    `/collection-centres/${encodeURIComponent(centreId)}/profile`,
    {
      accessToken,
      method: "PATCH",
      body: profile,
      ...options,
    }
  );
}

export function updateCollectionCentreInventory(
  accessToken,
  centreId,
  inventory,
  options = {}
) {
  return apiRequest(
    `/collection-centres/${encodeURIComponent(centreId)}/inventory`,
    {
      accessToken,
      method: "PATCH",
      body: inventory,
      ...options,
    }
  );
}

export function createCollectionCentreApplication(
  accessToken,
  application,
  options = {}
) {
  return apiRequest("/collection-centres/applications", {
    accessToken,
    method: "POST",
    body: application,
    ...options,
  });
}

export function createAssistanceRequest(accessToken, request, options = {}) {
  return apiRequest("/assistance-requests", {
    accessToken,
    method: "POST",
    body: request,
    ...options,
  });
}

export function getAssistanceRequests(accessToken, status, options = {}) {
  const query =
    typeof status === "string" && status
      ? `?status=${encodeURIComponent(status)}`
      : "";
  return apiRequest(`/assistance-requests${query}`, {
    accessToken,
    ...options,
  });
}

export function claimAssistanceRequest(accessToken, requestId, options = {}) {
  return apiRequest(
    `/assistance-requests/${encodeURIComponent(requestId)}/claim`,
    {
      accessToken,
      method: "POST",
      ...options,
    }
  );
}

export function completeAssistanceRequest(
  accessToken,
  requestId,
  options = {}
) {
  return apiRequest(
    `/assistance-requests/${encodeURIComponent(requestId)}/completion`,
    {
      accessToken,
      method: "PATCH",
      body: { completed: true },
      ...options,
    }
  );
}
