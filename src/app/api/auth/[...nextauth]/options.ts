import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

// The JWT and the session only identify the user. The `authorized` whitelist flag
// is read from the database per request (getAuthorizedSessionUser), so never copy
// it into either: a revoked user would keep access until the token expired.
export const options: NextAuthOptions = {
  providers: [
    GoogleProvider({
      // Omits the provider's default `image`, so the picture URL stays out of the session.
      profile(profile) {
        return { id: profile.sub, name: profile.name, email: profile.email };
      },
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    }),
  ],
};
