
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { randomUUID } from "node:crypto";

const client = new DynamoDBClient({ region: "ap-south-1" });
const db = DynamoDBDocumentClient.from(client);

const REGION = "ap-south-1";
const USER_POOL_ID =
  process.env.COGNITO_USER_POOL_ID || "ap-south-1_ZzrqCaIRM";
const USER_POOL_CLIENT_ID =
  process.env.COGNITO_USER_POOL_CLIENT_ID || "5bqkl2p5u9pjir4jgkvgt38fld";
const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${USER_POOL_ID}`;
const JWKS = createRemoteJWKSet(
  new URL(`${ISSUER}/.well-known/jwks.json`)
);
const LOW_STOCK_THRESHOLD = Number(
  process.env.INVENTORY_LOW_STOCK_THRESHOLD || 10
);
const CENTRES_TABLE = "CollectionCentres";
const REQUESTS_TABLE = "AssistanceRequests";
const PROFILES_TABLE = "UserProfiles";
const SELECTABLE_ROLES = new Set([
  "recipient",
  "volunteer",
  "collection-centre",
]);

const headers = {
  "Content-Type": "application/json",
};

function response(statusCode, body) {
  return { statusCode, headers, body: JSON.stringify(body) };
}

function parseBody(event) {
  if (!event.body) {
    return {};
  }

  try {
    const decoded = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
    return JSON.parse(decoded);
  } catch {
    throw { statusCode: 400, message: "Request body must be valid JSON." };
  }
}

function getBearerToken(event) {
  const authorization =
    event.headers?.authorization || event.headers?.Authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }
  return authorization.slice(7).trim();
}

async function verifyIdentity(event) {
  const token = getBearerToken(event);
  if (!token) {
    throw { statusCode: 401, message: "Authentication required." };
  }

  let verified;
  try {
    verified = await jwtVerify(token, JWKS, {
      issuer: ISSUER,
      audience: undefined,
    });
  } catch (error) {
    throw { statusCode: 401, message: "Invalid or expired access token." };
  }

  const claims = verified.payload;
  if (claims.token_use !== "access") {
    throw { statusCode: 401, message: "An access token is required." };
  }
  if (
    claims.client_id &&
    claims.client_id !== USER_POOL_CLIENT_ID
  ) {
    throw { statusCode: 401, message: "Token was issued for another application." };
  }
  if (!claims.sub) {
    throw { statusCode: 401, message: "Token identity is missing." };
  }

  return claims;
}

function normalizeRoleClaims(claims) {
  const groupValues = Array.isArray(claims["cognito:groups"])
    ? claims["cognito:groups"]
    : [];
  const rawRoles = [
    ...groupValues,
    claims["custom:role"],
    claims.role,
  ].filter(Boolean);
  const roles = rawRoles.map((role) => String(role).toLowerCase());

  if (roles.includes("admin")) {
    return "admin";
  }
  if (
    roles.includes("collectioncentre") ||
    roles.includes("collection centre") ||
    roles.includes("collection-centre") ||
    roles.includes("collection_centre")
  ) {
    return "collection-centre";
  }
  if (roles.includes("volunteer")) {
    return "volunteer";
  }
  if (roles.includes("recipient") || roles.includes("person in need")) {
    return "recipient";
  }
  return "unknown";
}

function normalizeProfileRole(role) {
  if (typeof role !== "string") {
    return null;
  }

  const normalized = role.trim().toLowerCase();
  if (normalized === "recipient") {
    return "recipient";
  }
  if (normalized === "volunteer") {
    return "volunteer";
  }
  if (
    normalized === "collection-centre" ||
    normalized === "collection centre" ||
    normalized === "collectioncentre" ||
    normalized === "collection_centre"
  ) {
    return "collection-centre";
  }
  return null;
}

async function getUserProfile(userId) {
  const result = await db.send(
    new GetCommand({
      TableName: PROFILES_TABLE,
      Key: { userId },
    })
  );
  return result.Item || null;
}

async function getIdentity(event) {
  const claims = await verifyIdentity(event);
  const profile = await getUserProfile(claims.sub);
  const claimsRole = normalizeRoleClaims(claims);
  const role =
    claimsRole === "admin"
      ? "admin"
      : normalizeProfileRole(profile?.role) || "unknown";

  return {
    userId: claims.sub,
    role,
    email: claims.email || "",
    name: claims.name || claims.email?.split("@")[0] || "User",
    claims,
  };
}

function requireRole(identity, allowedRoles) {
  if (!allowedRoles.includes(identity.role)) {
    throw { statusCode: 403, message: "You do not have permission for this operation." };
  }
}

function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

function deriveInventoryStatus(blanketQuantity, jacketQuantity) {
  const total = blanketQuantity + jacketQuantity;
  if (total === 0) {
    return "out-of-stock";
  }
  if (
    Number.isFinite(LOW_STOCK_THRESHOLD) &&
    total <= LOW_STOCK_THRESHOLD
  ) {
    return "low-stock";
  }
  return "available";
}

function normalizeCentreRecord(centre) {
  if (!centre) {
    return null;
  }
  return {
    ...centre,
    id: centre.centreId,
  };
}

async function getCentre(centreId) {
  const result = await db.send(
    new GetCommand({
      TableName: CENTRES_TABLE,
      Key: { centreId },
    })
  );
  return result.Item || null;
}

async function getLinkedCentreId(identity) {
  const profileResult = await db.send(
    new GetCommand({
      TableName: PROFILES_TABLE,
      Key: { userId: identity.userId },
    })
  );
  return profileResult.Item?.centreId || null;
}

async function resolveOwnedCentreId(identity) {
  const directCentreId =
    identity.claims?.["custom:centreId"] || identity.claims?.centreId;
  if (directCentreId) {
    return String(directCentreId);
  }
  return getLinkedCentreId(identity);
}

async function requireOwnedCentre(identity, centreId) {
  requireRole(identity, ["collection-centre"]);
  const ownedCentreId = await resolveOwnedCentreId(identity);

  if (!ownedCentreId || ownedCentreId !== centreId) {
    throw { statusCode: 403, message: "You can only manage your own collection centre." };
  }
}

function getPathSegments(event) {
  const rawPath =
    event.rawPath ||
    event.requestContext?.http?.path ||
    event.requestContext?.resourcePath ||
    "/";
  return rawPath.split("?")[0].replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export const handler = async (event) => {
  const method =
    event.requestContext?.http?.method ||
    event.httpMethod ||
    "GET";
  const segments = getPathSegments(event);

  try {
    if (method === "OPTIONS") {
      return response(200, { ok: true });
    }

    if (segments[0] === "user-profile") {
      const claims = await verifyIdentity(event);

      if (method === "GET" && segments.length === 1) {
        const profile = await getUserProfile(claims.sub);
        return response(200, {
          role: normalizeProfileRole(profile?.role),
        });
      }

      if (method === "POST" && segments.length === 2 && segments[1] === "role") {
        const body = parseBody(event);
        const role =
          typeof body.role === "string"
            ? body.role.trim().toLowerCase()
            : "";

        if (!SELECTABLE_ROLES.has(role)) {
          return response(400, {
            message:
              "Role must be Recipient, Volunteer, or Collection Centre.",
          });
        }

        const existingProfile = await getUserProfile(claims.sub);
        const existingRole = normalizeProfileRole(existingProfile?.role);
        if (existingRole) {
          return response(200, { role: existingRole });
        }

        const now = new Date().toISOString();
        try {
          await db.send(
            new UpdateCommand({
              TableName: PROFILES_TABLE,
              Key: { userId: claims.sub },
              UpdateExpression:
                "SET #role = :role, createdAt = if_not_exists(createdAt, :now), updatedAt = :now",
              ConditionExpression: "attribute_not_exists(#role)",
              ExpressionAttributeNames: { "#role": "role" },
              ExpressionAttributeValues: {
                ":role": role,
                ":now": now,
              },
            })
          );
          return response(201, { role });
        } catch (error) {
          if (error.name !== "ConditionalCheckFailedException") {
            throw error;
          }

          const currentProfile = await getUserProfile(claims.sub);
          const currentRole = normalizeProfileRole(currentProfile?.role);
          if (currentRole) {
            return response(200, { role: currentRole });
          }
          return response(409, {
            message:
              "A profile role is already set and cannot be replaced.",
          });
        }
      }

      return response(404, { message: "Route not found." });
    }

    if (
      segments.length === 0 &&
      method === "GET"
    ) {
      const result = await db.send(
        new ScanCommand({ TableName: CENTRES_TABLE })
      );
      return response(
        200,
        (result.Items || []).map(normalizeCentreRecord)
      );
    }

    if (segments[0] === "collection-centres") {
      if (method === "GET" && segments.length === 2 && segments[1] === "me") {
        const identity = await getIdentity(event);
        requireRole(identity, ["collection-centre"]);
        const centreId = await resolveOwnedCentreId(identity);
        if (!centreId) {
          return response(404, {
            message:
              "No collection centre is linked to this account. Ask an administrator to set the centreId.",
          });
        }
        const centre = await getCentre(centreId);
        if (!centre) {
          return response(404, { message: "Collection centre not found." });
        }
        return response(200, normalizeCentreRecord(centre));
      }

      if (method === "GET" && segments.length === 1) {
        const result = await db.send(
          new ScanCommand({ TableName: CENTRES_TABLE })
        );
        return response(
          200,
          (result.Items || []).map(normalizeCentreRecord)
        );
      }

      if (method === "GET" && segments.length === 2) {
        const centreId = decodeSegment(segments[1]);
        const centre = await getCentre(centreId);
        if (!centre) {
          return response(404, { message: "Collection centre not found." });
        }
        return response(200, normalizeCentreRecord(centre));
      }

      if (
        method === "PATCH" &&
        segments.length === 3 &&
        ["profile", "inventory"].includes(segments[2])
      ) {
        const identity = await getIdentity(event);
        const centreId = decodeSegment(segments[1]);
        await requireOwnedCentre(identity, centreId);
        const centre = await getCentre(centreId);
        if (!centre) {
          return response(404, { message: "Collection centre not found." });
        }

        const body = parseBody(event);
        const now = new Date().toISOString();

        if (segments[2] === "profile") {
          const allowedFields = [
            "name",
            "address",
            "phone",
            "email",
            "OpeningHours",
            "latitude",
            "longitude",
          ];
          const updates = {};

          for (const field of allowedFields) {
            if (Object.prototype.hasOwnProperty.call(body, field)) {
              updates[field] = body[field];
            }
          }

          if (typeof updates.name !== "undefined" && !String(updates.name).trim()) {
            return response(400, { message: "Centre name cannot be empty." });
          }
          if (typeof updates.name !== "undefined") {
            updates.name = updates.name.trim();
          }
          if (typeof updates.address !== "undefined" && !String(updates.address).trim()) {
            return response(400, { message: "Centre address cannot be empty." });
          }
          if (typeof updates.address !== "undefined") {
            updates.address = updates.address.trim();
          }
          if (typeof updates.phone !== "undefined" && typeof updates.phone !== "string") {
            return response(400, { message: "Phone must be a string." });
          }
          if (typeof updates.email !== "undefined") {
            if (
              typeof updates.email !== "string" ||
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.email)
            ) {
              return response(400, { message: "Enter a valid email address." });
            }
          }
          if (typeof updates.OpeningHours !== "undefined" && typeof updates.OpeningHours !== "string") {
            return response(400, { message: "OpeningHours must be a string." });
          }
          if (
            typeof updates.latitude !== "undefined" &&
            (!Number.isFinite(updates.latitude) ||
              updates.latitude < -90 ||
              updates.latitude > 90)
          ) {
            return response(400, { message: "Latitude must be between -90 and 90." });
          }
          if (
            typeof updates.longitude !== "undefined" &&
            (!Number.isFinite(updates.longitude) ||
              updates.longitude < -180 ||
              updates.longitude > 180)
          ) {
            return response(400, { message: "Longitude must be between -180 and 180." });
          }
          if (Object.keys(updates).length === 0) {
            return response(400, { message: "No editable profile fields were provided." });
          }

          updates.profileUpdatedAt = now;

          const names = {};
          const values = {};
          const expressions = [];
          Object.entries(updates).forEach(([field, value], index) => {
            const nameKey = `#field${index}`;
            const valueKey = `:value${index}`;
            names[nameKey] = field;
            values[valueKey] = value;
            expressions.push(`${nameKey} = ${valueKey}`);
          });

          await db.send(
            new UpdateCommand({
              TableName: CENTRES_TABLE,
              Key: { centreId },
              UpdateExpression: `SET ${expressions.join(", ")}`,
              ExpressionAttributeNames: names,
              ExpressionAttributeValues: values,
              ConditionExpression: "attribute_exists(centreId)",
              ReturnValues: "ALL_NEW",
            })
          );

          const refreshed = await getCentre(centreId);
          return response(200, normalizeCentreRecord(refreshed));
        }

        const { blanketQuantity, jacketQuantity } = body;
        if (
          typeof blanketQuantity !== "undefined" &&
          !isNonNegativeInteger(blanketQuantity)
        ) {
          return response(400, { message: "Blanket quantity must be a non-negative integer." });
        }
        if (
          typeof jacketQuantity !== "undefined" &&
          !isNonNegativeInteger(jacketQuantity)
        ) {
          return response(400, { message: "Jacket quantity must be a non-negative integer." });
        }
        if (
          typeof blanketQuantity === "undefined" &&
          typeof jacketQuantity === "undefined"
        ) {
          return response(400, { message: "Provide blanketQuantity and/or jacketQuantity." });
        }

        const newBlankets =
          typeof blanketQuantity === "undefined"
            ? centre.blanketQuantity
            : blanketQuantity;
        const newJackets =
          typeof jacketQuantity === "undefined"
            ? centre.jacketQuantity
            : jacketQuantity;
        if (
          !isNonNegativeInteger(newBlankets) ||
          !isNonNegativeInteger(newJackets)
        ) {
          return response(500, {
            message: "Stored inventory quantities are invalid.",
          });
        }
        const inventoryStatus = deriveInventoryStatus(
          newBlankets,
          newJackets
        );

        const inventoryUpdates = {
          blanketQuantity: newBlankets,
          jacketQuantity: newJackets,
          inventoryStatus,
          inventoryUpdatedAt: now,
          inventoryIsDemonstration: true,
        };
        const names = {};
        const values = {};
        const expressions = [];
        Object.entries(inventoryUpdates).forEach(([field, value], index) => {
          const nameKey = `#field${index}`;
          const valueKey = `:value${index}`;
          names[nameKey] = field;
          values[valueKey] = value;
          expressions.push(`${nameKey} = ${valueKey}`);
        });

        await db.send(
          new UpdateCommand({
            TableName: CENTRES_TABLE,
            Key: { centreId },
            UpdateExpression: `SET ${expressions.join(", ")}`,
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
            ConditionExpression: "attribute_exists(centreId)",
            ReturnValues: "ALL_NEW",
          })
        );

        const refreshed = await getCentre(centreId);
        return response(200, normalizeCentreRecord(refreshed));
      }
    }

    if (segments[0] === "assistance-requests") {
      if (method === "POST" && segments.length === 1) {
        const identity = await getIdentity(event);
        requireRole(identity, ["recipient"]);
        const body = parseBody(event);
        const requiredTextFields = ["contact", "location"];
        for (const field of requiredTextFields) {
          if (typeof body[field] !== "string" || !body[field].trim()) {
            return response(400, { message: `${field} is required.` });
          }
        }
        if (!isNonNegativeInteger(body.blanketsRequired)) {
          return response(400, { message: "Blankets required must be a non-negative integer." });
        }
        if (
          typeof body.jacketsRequired !== "undefined" &&
          (!isNonNegativeInteger(body.jacketsRequired))
        ) {
          return response(400, { message: "Jackets required must be a non-negative integer." });
        }

        const jacketsRequired = body.jacketsRequired || 0;
        if (body.blanketsRequired === 0 && jacketsRequired === 0) {
          return response(400, { message: "Request at least one blanket or jacket." });
        }

        const now = new Date().toISOString();
        const requestId = `REQ-${randomUUID()}`;
        const request = {
          requestId,
          recipientId: identity.userId,
          recipientName: body.name?.trim() || identity.name,
          contact: body.contact.trim(),
          location: body.location.trim(),
          blanketsRequired: body.blanketsRequired,
          jacketsRequired,
          additionalInformation:
            typeof body.additionalInformation === "string"
              ? body.additionalInformation.trim()
              : "",
          status: "PENDING",
          createdAt: now,
          updatedAt: now,
        };

        await db.send(
          new PutCommand({
            TableName: REQUESTS_TABLE,
            Item: request,
            ConditionExpression: "attribute_not_exists(requestId)",
          })
        );
        return response(201, request);
      }

      if (method === "GET" && segments.length === 1) {
        const identity = await getIdentity(event);
        const result = await db.send(
          new ScanCommand({ TableName: REQUESTS_TABLE })
        );
        let requests = result.Items || [];

        if (identity.role === "recipient") {
          requests = requests.filter(
            (request) => request.recipientId === identity.userId
          );
        } else if (identity.role === "volunteer") {
          const statusFilter =
            typeof event.queryStringParameters?.status === "string"
              ? event.queryStringParameters.status.toUpperCase()
              : null;
          const allowedFilters = [
            "PENDING",
            "CLAIMED",
            "COMPLETED",
          ];
          if (
            statusFilter &&
            statusFilter !== "ALL" &&
            !allowedFilters.includes(statusFilter)
          ) {
            return response(400, {
              message: "Invalid assistance-request status filter.",
            });
          }
          requests = requests.filter((request) => {
            if (statusFilter && statusFilter !== "ALL") {
              if (statusFilter === "PENDING") {
                return request.status === "PENDING";
              }
              if (statusFilter === "CLAIMED") {
                return (
                  request.status === "CLAIMED" &&
                  request.volunteerId === identity.userId
                );
              }
              return (
                request.status === "COMPLETED" &&
                request.volunteerId === identity.userId
              );
            }
            return (
              request.status === "PENDING" ||
              (request.status === "CLAIMED" &&
                request.volunteerId === identity.userId) ||
              (request.status === "COMPLETED" &&
                request.volunteerId === identity.userId)
            );
          });
        } else {
          requireRole(identity, ["admin"]);
        }

        requests.sort((left, right) =>
          String(right.createdAt || "").localeCompare(
            String(left.createdAt || "")
          )
        );
        return response(200, requests);
      }

      if (
        method === "POST" &&
        segments.length === 3 &&
        segments[2] === "claim"
      ) {
        const identity = await getIdentity(event);
        requireRole(identity, ["volunteer"]);
        const requestId = decodeSegment(segments[1]);
        const now = new Date().toISOString();
        const existing = await db.send(
          new GetCommand({
            TableName: REQUESTS_TABLE,
            Key: { requestId },
          })
        );
        if (!existing.Item) {
          return response(404, { message: "Assistance request not found." });
        }
        if (existing.Item.status !== "PENDING") {
          return response(409, {
            message: "This request is no longer available to claim.",
          });
        }

        try {
          await db.send(
            new UpdateCommand({
              TableName: REQUESTS_TABLE,
              Key: { requestId },
              UpdateExpression:
                "SET #status = :claimed, volunteerId = :volunteerId, claimedAt = :now, updatedAt = :now",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: {
                ":pending": "PENDING",
                ":claimed": "CLAIMED",
                ":volunteerId": identity.userId,
                ":now": now,
              },
              ConditionExpression:
                "#status = :pending AND attribute_not_exists(volunteerId)",
              ReturnValues: "ALL_NEW",
            })
          );
        } catch (error) {
          if (
            error.name === "ConditionalCheckFailedException"
          ) {
            return response(409, {
              message: "This request is no longer available to claim.",
            });
          }
          throw error;
        }

        const refreshed = await db.send(
          new GetCommand({
            TableName: REQUESTS_TABLE,
            Key: { requestId },
          })
        );
        if (!refreshed.Item) {
          return response(404, { message: "Assistance request not found." });
        }
        return response(200, refreshed.Item);
      }

      if (
        method === "PATCH" &&
        segments.length === 3 &&
        segments[2] === "completion"
      ) {
        const identity = await getIdentity(event);
        requireRole(identity, ["volunteer", "admin"]);
        const requestId = decodeSegment(segments[1]);
        const now = new Date().toISOString();
        const body = parseBody(event);

        if (body.completed !== true) {
          return response(400, { message: "Set completed to true to complete the delivery." });
        }
        const existing = await db.send(
          new GetCommand({
            TableName: REQUESTS_TABLE,
            Key: { requestId },
          })
        );
        if (!existing.Item) {
          return response(404, { message: "Assistance request not found." });
        }
        if (existing.Item.status !== "CLAIMED") {
          return response(409, {
            message: "Only a claimed request can be marked completed.",
          });
        }

        try {
          await db.send(
            new UpdateCommand({
              TableName: REQUESTS_TABLE,
              Key: { requestId },
              UpdateExpression:
                "SET #status = :completed, completedAt = :now, updatedAt = :now",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: {
                ":claimed": "CLAIMED",
                ":completed": "COMPLETED",
                ":now": now,
                ":volunteerId": identity.userId,
              },
              ConditionExpression:
                identity.role === "admin"
                  ? "#status = :claimed"
                  : "#status = :claimed AND volunteerId = :volunteerId",
              ReturnValues: "ALL_NEW",
            })
          );
        } catch (error) {
          if (error.name === "ConditionalCheckFailedException") {
            return response(403, {
              message: "Only the volunteer who claimed this request can complete it.",
            });
          }
          throw error;
        }

        const refreshed = await db.send(
          new GetCommand({
            TableName: REQUESTS_TABLE,
            Key: { requestId },
          })
        );
        return refreshed.Item
          ? response(200, refreshed.Item)
          : response(404, { message: "Assistance request not found." });
      }
    }

    return response(404, { message: "Route not found." });
  } catch (error) {
    if (error.statusCode) {
      return response(error.statusCode, { message: error.message });
    }
    console.error("Unhandled Lambda error", {
      name: error.name,
      message: error.message,
    });
    return response(500, {
      message: "An unexpected server error occurred.",
    });
  }
};
