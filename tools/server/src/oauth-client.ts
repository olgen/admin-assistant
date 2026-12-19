// The shared Google OAuth client of admin-assistant (Google Cloud project
// admin-assistant-518106, a "Desktop app" client). Google treats desktop clients as public:
// "Desktop apps are public clients and cannot keep secrets confidential", so the
// secret here is not a password; sign-ins still need each user's own consent.
// The app is unverified: meant for a few people the maintainer knows personally
// (Google caps unverified apps at 100 users). Anyone can use their own client
// instead by putting it in ~/.admin-assistant/google/oauth-client.json.
export const SHARED_OAUTH_CLIENT = {
  client_id: "561127010832-jpli9s5hblqtd0j82f37fin0jjdua0aq.apps.googleusercontent.com",
  client_secret: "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",
};
