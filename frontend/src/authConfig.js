export const cognitoClientId = "5bqkl2p5u9pjir4jgkvgt38fld";

export const cognitoHostedUiLogoutEndpoint =
  "https://ap-south-1zzrqcairm.auth.ap-south-1.amazoncognito.com/logout";

export const cognitoAuthConfig = {
  authority:
    "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_ZzrqCaIRM",
  client_id: cognitoClientId,
  redirect_uri: "http://localhost:5173",
  response_type: "code",
  scope: "openid email",
  onSigninCallback: () => {
    window.history.replaceState(
      {},
      document.title,
      window.location.pathname
    );
  },
};
