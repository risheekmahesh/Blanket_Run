
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
  UpdateCommand,
  TransactWriteCommand,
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
const INVENTORY_TRANSACTIONS_TABLE =
  process.env.INVENTORY_TRANSACTIONS_TABLE || "InventoryTransactions";
const MAX_INVENTORY_QUANTITY = 100000;
const MAX_REQUEST_QUANTITY = 1000;
const SWITCHABLE_ROLES = new Set([
  "recipient",
  "volunteer",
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
  if (groupValues.some((group) => String(group).toLowerCase() === "admin")) {
    return "admin";
  }
  const rawRoles = [claims["custom:role"], claims.role].filter(
    (role) => role && String(role).toLowerCase() !== "admin"
  );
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

function normalizeAuthorizedRoles(roles) {
  return [...new Set(roles.map(normalizeProfileRole).filter(Boolean))];
}

async function getAuthorizedRoles(userId, profile) {
  if (!profile) {
    return [];
  }
  if (typeof profile.roles !== "undefined") {
    if (!Array.isArray(profile.roles)) {
      throw {
        statusCode: 500,
        message: "The stored authorized roles are invalid.",
      };
    }
    return normalizeAuthorizedRoles(profile.roles);
  }

  const activeRole = normalizeProfileRole(profile.role);
  if (!activeRole) {
    return [];
  }
  const roles = SWITCHABLE_ROLES.has(activeRole)
    ? [...SWITCHABLE_ROLES]
    : [activeRole];

  try {
    const result = await db.send(
      new UpdateCommand({
        TableName: PROFILES_TABLE,
        Key: { userId },
        UpdateExpression: "SET #roles = :roles, updatedAt = :now",
        ConditionExpression:
          "attribute_not_exists(#roles) AND #role = :activeRole",
        ExpressionAttributeNames: {
          "#roles": "roles",
          "#role": "role",
        },
        ExpressionAttributeValues: {
          ":roles": roles,
          ":now": new Date().toISOString(),
          ":activeRole": profile.role,
        },
        ReturnValues: "ALL_NEW",
      })
    );
    return normalizeAuthorizedRoles(result.Attributes.roles);
  } catch (error) {
    if (error.name !== "ConditionalCheckFailedException") {
      throw error;
    }

    const currentProfile = await getUserProfile(userId);
    if (Array.isArray(currentProfile?.roles)) {
      return normalizeAuthorizedRoles(currentProfile.roles);
    }
    throw {
      statusCode: 409,
      message: "The profile changed while its authorized roles were being updated. Reload and retry.",
    };
  }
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
  const claimRoles = normalizeRoleClaims(claims);
  const profileRoles =
    claimRoles === "admin"
      ? []
      : await getAuthorizedRoles(claims.sub, profile);
  const activeProfileRole = normalizeProfileRole(profile?.role);
  const role =
    claimRoles === "admin"
      ? "admin"
      : activeProfileRole && profileRoles.includes(activeProfileRole)
        ? activeProfileRole
        : "unknown";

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
  const centre = await getCentre(centreId);
  if (!centre) {
    throw { statusCode: 404, message: "Collection centre not found." };
  }
  if (
    centre.verificationStatus &&
    !["approved", "demo"].includes(centre.verificationStatus)
  ) {
    throw {
      statusCode: 403,
      message: `Collection centre access is ${centre.verificationStatus || "pending"}.`,
    };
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
        if (normalizeRoleClaims(claims) === "admin") {
          return response(200, { role: "admin", roles: [] });
        }
        const roles = await getAuthorizedRoles(claims.sub, profile);
        const activeRole = normalizeProfileRole(profile?.role);
        return response(200, {
          role: activeRole && roles.includes(activeRole) ? activeRole : null,
          roles,
        });
      }

      if (method === "POST" && segments.length === 2 && segments[1] === "role") {
        if (normalizeRoleClaims(claims) === "admin") {
          return response(403, {
            message: "Administrator accounts cannot switch application roles.",
          });
        }
        const body = parseBody(event);
        const role =
          typeof body.role === "string"
            ? body.role.trim().toLowerCase()
            : "";

        if (!SWITCHABLE_ROLES.has(role)) {
          return response(400, {
            message: "Role must be Recipient or Volunteer.",
          });
        }

        const existingProfile = await getUserProfile(claims.sub);
        const existingRole = normalizeProfileRole(existingProfile?.role);
        if (existingRole === "collection-centre") {
          return response(403, {
            message: "Collection Centre role changes require administrator approval.",
          });
        }
        if (
          existingProfile?.role !== undefined &&
          existingProfile.role !== null &&
          !existingRole
        ) {
          return response(403, { message: "This role cannot be changed here." });
        }

        const authorizedRoles = await getAuthorizedRoles(
          claims.sub,
          existingProfile
        );
        const now = new Date().toISOString();
        if (authorizedRoles.length === 0) {
          if (
            Array.isArray(existingProfile?.roles) &&
            (existingProfile.roles.length > 0 || existingRole)
          ) {
            return response(403, {
              message: "No supported roles are authorized for this account.",
            });
          }
          try {
            const result = await db.send(
              new UpdateCommand({
                TableName: PROFILES_TABLE,
                Key: { userId: claims.sub },
                UpdateExpression:
                  "SET #role = :role, #roles = :roles, createdAt = if_not_exists(createdAt, :now), updatedAt = :now",
                ConditionExpression:
                  "attribute_not_exists(#role) AND (attribute_not_exists(#roles) OR size(#roles) = :empty)",
                ExpressionAttributeNames: {
                  "#role": "role",
                  "#roles": "roles",
                },
                ExpressionAttributeValues: {
                  ":role": role,
                  ":roles": [...SWITCHABLE_ROLES],
                  ":now": now,
                  ":empty": 0,
                },
                ReturnValues: "ALL_NEW",
              })
            );
            return response(201, {
              role: result.Attributes.role,
              roles: normalizeAuthorizedRoles(result.Attributes.roles),
            });
          } catch (error) {
            if (error.name !== "ConditionalCheckFailedException") {
              throw error;
            }
            return response(409, {
              message: "The profile changed while setting up roles. Reload and retry.",
            });
          }
        }

        if (!authorizedRoles.includes(role)) {
          return response(403, {
            message: "The requested role is not authorized for this account.",
          });
        }

        try {
          const result = await db.send(
            new UpdateCommand({
              TableName: PROFILES_TABLE,
              Key: { userId: claims.sub },
              UpdateExpression:
                "SET #role = :role, updatedAt = :now",
              ConditionExpression:
                "contains(#roles, :role) AND (attribute_not_exists(#role) OR #role IN (:recipient, :volunteer))",
              ExpressionAttributeNames: {
                "#role": "role",
                "#roles": "roles",
              },
              ExpressionAttributeValues: {
                ":role": role,
                ":now": now,
                ":recipient": "recipient",
                ":volunteer": "volunteer",
              },
              ReturnValues: "ALL_NEW",
            })
          );
          return response(200, {
            role: result.Attributes.role,
            roles: normalizeAuthorizedRoles(result.Attributes.roles),
          });
        } catch (error) {
          if (error.name === "ConditionalCheckFailedException") {
            return response(403, {
              message: "The requested role is no longer authorized for this account.",
            });
          }
          throw error;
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
        (result.Items || [])
          .filter((centre) =>
            !centre.verificationStatus ||
            ["approved", "demo"].includes(centre.verificationStatus)
          )
          .map(normalizeCentreRecord)
      );
    }

    if (segments[0] === "collection-centres") {
      if (method === "POST" && segments.length === 2 && segments[1] === "applications") {
        const identity = await getIdentity(event);
        requireRole(identity, ["recipient", "volunteer"]);
        const profile = await getUserProfile(identity.userId);
        if (profile?.centreId) {
          return response(409, { message: "This account already has a collection-centre application." });
        }
        const body = parseBody(event);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const address = typeof body.address === "string" ? body.address.trim() : "";
        const phone = typeof body.phone === "string" ? body.phone.trim() : "";
        const email = typeof body.email === "string" ? body.email.trim() : "";
        if (!name || !address) {
          return response(400, { message: "Centre name and address are required." });
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return response(400, { message: "Enter a valid email address." });
        }
        if (
          typeof body.latitude !== "undefined" &&
          (!Number.isFinite(body.latitude) || body.latitude < -90 || body.latitude > 90)
        ) {
          return response(400, { message: "Latitude must be between -90 and 90." });
        }
        if (
          typeof body.longitude !== "undefined" &&
          (!Number.isFinite(body.longitude) || body.longitude < -180 || body.longitude > 180)
        ) {
          return response(400, { message: "Longitude must be between -180 and 180." });
        }

        const now = new Date().toISOString();
        const centreId = `CENTRE-${randomUUID()}`;
        const centre = {
          centreId,
          ownerId: identity.userId,
          name,
          address,
          phone,
          email,
          OpeningHours: typeof body.OpeningHours === "string" ? body.OpeningHours.trim() : "",
          latitude: Number.isFinite(body.latitude) ? body.latitude : null,
          longitude: Number.isFinite(body.longitude) ? body.longitude : null,
          verificationStatus: "pending",
          blanketQuantity: 0,
          jacketQuantity: 0,
          inventoryStatus: "out-of-stock",
          inventoryUpdatedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        await db.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: CENTRES_TABLE,
                  Item: centre,
                  ConditionExpression: "attribute_not_exists(centreId)",
                },
              },
              {
                Update: {
                  TableName: PROFILES_TABLE,
                  Key: { userId: identity.userId },
                  UpdateExpression:
                    "SET centreId = :centreId, centreApplicationStatus = :pending, updatedAt = :now",
                  ExpressionAttributeValues: {
                    ":centreId": centreId,
                    ":pending": "pending",
                    ":now": now,
                  },
                  ConditionExpression: "attribute_not_exists(centreId)",
                },
              },
            ],
          })
        );
        return response(201, normalizeCentreRecord(centre));
      }

      if (
        method === "PATCH" &&
        segments.length === 3 &&
        segments[2] === "verification"
      ) {
        const identity = await getIdentity(event);
        requireRole(identity, ["admin"]);
        const centreId = decodeSegment(segments[1]);
        const body = parseBody(event);
        const status = typeof body.status === "string"
          ? body.status.trim().toLowerCase()
          : "";
        if (!["approved", "rejected", "suspended"].includes(status)) {
          return response(400, {
            message: "Status must be approved, rejected, or suspended.",
          });
        }
        const centre = await getCentre(centreId);
        if (!centre) {
          return response(404, { message: "Collection centre not found." });
        }
        const now = new Date().toISOString();
        await db.send(
          new UpdateCommand({
            TableName: CENTRES_TABLE,
            Key: { centreId },
            UpdateExpression:
              "SET verificationStatus = :status, verificationUpdatedAt = :now, verificationUpdatedBy = :admin",
            ExpressionAttributeValues: {
              ":status": status,
              ":now": now,
              ":admin": identity.userId,
            },
            ConditionExpression: "attribute_exists(centreId)",
            ReturnValues: "ALL_NEW",
          })
        );
        if (status === "approved") {
          const ownerProfile = await getUserProfile(centre.ownerId);
          const ownerRoles = await getAuthorizedRoles(
            centre.ownerId,
            ownerProfile
          );
          const approvedRoles = [
            ...new Set([...ownerRoles, "collection-centre"]),
          ];
          await db.send(
            new UpdateCommand({
              TableName: PROFILES_TABLE,
              Key: { userId: centre.ownerId },
              UpdateExpression:
                "SET #role = :role, #roles = :roles, centreApplicationStatus = :approved, updatedAt = :now",
              ExpressionAttributeNames: {
                "#role": "role",
                "#roles": "roles",
              },
              ExpressionAttributeValues: {
                ":role": "collection-centre",
                ":roles": approvedRoles,
                ":approved": "approved",
                ":now": now,
              },
            })
          );
        }
        const refreshed = await getCentre(centreId);
        return response(200, normalizeCentreRecord(refreshed));
      }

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
        let centres = result.Items || [];
        if (getBearerToken(event)) {
          const identity = await getIdentity(event);
          if (identity.role !== "admin") {
            centres = centres.filter((centre) =>
              !centre.verificationStatus ||
              ["approved", "demo"].includes(centre.verificationStatus)
            );
          }
        } else {
          centres = centres.filter((centre) =>
            !centre.verificationStatus ||
            ["approved", "demo"].includes(centre.verificationStatus)
          );
        }
        return response(
          200,
          centres.map(normalizeCentreRecord)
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
        if (identity.role === "admin") {
          const centre = await getCentre(centreId);
          if (!centre) {
            return response(404, { message: "Collection centre not found." });
          }
        } else {
          await requireOwnedCentre(identity, centreId);
        }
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

        const itemType =
          typeof body.itemType === "string"
            ? body.itemType.trim().toLowerCase()
            : "";
        const operation =
          typeof body.operation === "string"
            ? body.operation.trim().toLowerCase()
            : "";
        if (!["blanket", "jacket"].includes(itemType)) {
          return response(400, { message: "itemType must be blanket or jacket." });
        }
        if (!["increase", "decrease", "set"].includes(operation)) {
          return response(400, { message: "operation must be increase, decrease, or set." });
        }
        if (
          !Number.isInteger(body.quantity) ||
          body.quantity < 0 ||
          body.quantity > MAX_INVENTORY_QUANTITY
        ) {
          return response(400, {
            message: `Quantity must be a positive integer between 1 and ${MAX_INVENTORY_QUANTITY}.`,
          });
        }
        if (operation === "set" && body.quantity < 0) {
          return response(400, { message: "Set quantity cannot be negative." });
        }

        const currentQuantity =
          itemType === "blanket"
            ? Number(centre.blanketQuantity)
            : Number(centre.jacketQuantity);
        if (!isNonNegativeInteger(currentQuantity)) {
          return response(500, { message: "Stored inventory quantity is invalid." });
        }
        const newQuantity =
          operation === "increase"
            ? currentQuantity + body.quantity
            : operation === "decrease"
              ? currentQuantity - body.quantity
              : body.quantity;
        if (
          newQuantity < 0 ||
          newQuantity > MAX_INVENTORY_QUANTITY
        ) {
          return response(400, {
            message: "The resulting inventory is invalid or exceeds the allowed maximum.",
          });
        }

        const quantityField =
          itemType === "blanket" ? "blanketQuantity" : "jacketQuantity";
        const transactionId = `INV-${randomUUID()}`;
        const expectedQuantity = currentQuantity;
        const inventoryStatus = deriveInventoryStatus(
          itemType === "blanket" ? newQuantity : Number(centre.blanketQuantity),
          itemType === "jacket" ? newQuantity : Number(centre.jacketQuantity)
        );
        try {
          await db.send(
            new TransactWriteCommand({
              TransactItems: [
                {
                  Update: {
                    TableName: CENTRES_TABLE,
                    Key: { centreId },
                    UpdateExpression:
                      `SET #quantity = :newQuantity, inventoryStatus = :status, inventoryUpdatedAt = :now`,
                    ConditionExpression:
                      `attribute_exists(centreId) AND #quantity = :previousQuantity`,
                    ExpressionAttributeNames: { "#quantity": quantityField },
                    ExpressionAttributeValues: {
                      ":newQuantity": newQuantity,
                      ":status": inventoryStatus,
                      ":now": now,
                      ":previousQuantity": expectedQuantity,
                    },
                  },
                },
                {
                  Put: {
                    TableName: INVENTORY_TRANSACTIONS_TABLE,
                    Item: {
                      transactionId,
                      centreId,
                      itemType,
                      operation,
                      quantityChanged: body.quantity,
                      previousQuantity: expectedQuantity,
                      newQuantity,
                      updatedBy: identity.userId,
                      timestamp: now,
                      reason:
                        typeof body.reason === "string"
                          ? body.reason.trim().slice(0, 500)
                          : "",
                    },
                    ConditionExpression:
                      "attribute_not_exists(transactionId)",
                  },
                },
              ],
            })
          );
        } catch (error) {
          if (error.name === "TransactionCanceledException") {
            return response(409, {
              message: "Inventory changed concurrently. Review the latest quantity and retry.",
            });
          }
          throw error;
        }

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
          body.blanketsRequired > MAX_REQUEST_QUANTITY ||
          (typeof body.jacketsRequired !== "undefined" &&
            body.jacketsRequired > MAX_REQUEST_QUANTITY)
        ) {
          return response(400, {
            message: `Requested quantities cannot exceed ${MAX_REQUEST_QUANTITY}.`,
          });
        }
        const contact = body.contact.trim();
        const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
        const validPhone = /^\+?[0-9][0-9\s().-]{7,19}$/.test(contact);
        if (!validEmail && !validPhone) {
          return response(400, {
            message: "Enter a valid phone number or email address.",
          });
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
        const clientRequestId =
          typeof body.clientRequestId === "string"
            ? body.clientRequestId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80)
            : "";
        const requestId = clientRequestId
          ? `REQ-${clientRequestId}`
          : `REQ-${randomUUID()}`;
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

        try {
          await db.send(
            new PutCommand({
              TableName: REQUESTS_TABLE,
              Item: request,
              ConditionExpression: "attribute_not_exists(requestId)",
            })
          );
          return response(201, request);
        } catch (error) {
          if (error.name === "ConditionalCheckFailedException") {
            const existing = await db.send(
              new GetCommand({
                TableName: REQUESTS_TABLE,
                Key: { requestId },
              })
            );
            if (existing.Item?.recipientId === identity.userId) {
              return response(200, existing.Item);
            }
            return response(409, { message: "This request identifier is already in use." });
          }
          throw error;
        }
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
