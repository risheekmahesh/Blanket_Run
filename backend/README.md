# Blanket Run Lambda deployment

The Lambda source is in `index.mjs`. The deployment archive is
`blanket-run-lambda.zip`.

## Deploy

1. In Lambda, open `blanket-run-api`.
2. Upload `blanket-run-lambda.zip`.
3. Set the runtime handler to `index.handler` or `index.mjs` according to the
   existing Lambda runtime configuration.
4. Set these optional environment variables:
   - `COGNITO_USER_POOL_ID=ap-south-1_ZzrqCaIRM`
   - `COGNITO_USER_POOL_CLIENT_ID=5bqkl2p5u9pjir4jgkvgt38fld`
   - `INVENTORY_LOW_STOCK_THRESHOLD=10`
5. Confirm the Lambda execution role can read and write:
   - `CollectionCentres`
   - `AssistanceRequests`
   - `UserProfiles`

## Cognito role configuration

Role authorization is read from Cognito access-token claims:

- Cognito group `Volunteer`, or `custom:role=Volunteer`
- Cognito group `Collection Centre`, or `custom:role=Collection Centre`
- Cognito group `Recipient`, or `custom:role=Recipient`

For a collection-centre account, set `custom:centreId` to the matching DynamoDB
`centreId`, such as `CENTRE001`. This can alternatively be stored as
`centreId` on the matching `UserProfiles` item using `userId` as the partition
key.

The Lambda verifies the Cognito issuer and JWKS signature. Function URL
authentication must remain JWT-independent in AWS if JWT verification is
implemented in Lambda; do not enable an unrestricted public write route.

## API routes

- `GET /` and `GET /collection-centres`
- `GET /collection-centres/{centreId}`
- `GET /collection-centres/me`
- `PATCH /collection-centres/{centreId}/profile`
- `PATCH /collection-centres/{centreId}/inventory`
- `POST /assistance-requests`
- `GET /assistance-requests`
- `POST /assistance-requests/{requestId}/claim`
- `PATCH /assistance-requests/{requestId}/completion`
