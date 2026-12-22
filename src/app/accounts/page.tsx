import React, { Suspense } from "react";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getAccountsData } from "./getAccountsData";
import AccountsPage from "./AccountsPage";
import PageLoader from "@components/PageLoader/PageLoader";
import Unauthorized from "@components/Unauthorized/Unauthorized";

async function AccountsLoader() {
  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const accountsData = await getAccountsData(user.id);

  return <AccountsPage initialData={accountsData} />;
}

export default function Page() {
  return (
    <div className="h-full">
      <h3 className="text-xl font-semibold mb-4">Current connected accounts</h3>
      <Suspense fallback={<PageLoader />}>
        <AccountsLoader />
      </Suspense>
    </div>
  );
}
