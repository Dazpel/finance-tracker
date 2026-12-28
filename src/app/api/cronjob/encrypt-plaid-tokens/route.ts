import prisma from "@lib/prisma/prismaClient";
import { ENCRYPTED_PREFIX } from "@lib/crypto/constants";
import { encryptSecret } from "@lib/crypto/encryptSecret";

// TEMPORARY, run by hand once: encrypts Plaid tokens saved before encryption existed.
// Safe to run again. Delete it, and the plain-text fallback in decryptSecret, once
// `remaining` is 0.
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("Authorization") !== `Bearer ${secret}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const isPlain = { NOT: { accessToken: { startsWith: ENCRYPTED_PREFIX } } };

  try {
    const accounts = await prisma.plaidAccount.findMany({
      where: isPlain,
      select: { id: true, accessToken: true },
    });

    let encrypted = 0;
    for (const { id, accessToken } of accounts) {
      // Matching the old value skips a row that was reconnected in the meantime.
      const { count } = await prisma.plaidAccount.updateMany({
        where: { id, accessToken },
        data: { accessToken: encryptSecret(accessToken) },
      });
      encrypted += count;
    }

    const remaining = await prisma.plaidAccount.count({ where: isPlain });
    return Response.json({ success: true, encrypted, remaining });
  } catch (error) {
    // Name only: a Prisma error message can include the query's values.
    console.error("[encrypt-plaid-tokens]", error instanceof Error ? error.name : "unknown error");
    return Response.json({ success: false, error: "Encryption failed" }, { status: 500 });
  }
}
