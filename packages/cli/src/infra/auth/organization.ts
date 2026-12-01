import { Storage } from "../storage";
import { authStatePath } from "./configuration";

const CURRENT_ORG_KEY = "auth/currentOrganization";

export async function getCurrentOrganization(): Promise<string | null> {
  try {
    const exists = await Storage.fileExists(authStatePath(CURRENT_ORG_KEY));
    if (!exists) {
      return null;
    }
    return await Storage.readToString(authStatePath(CURRENT_ORG_KEY));
  } catch {
    return null;
  }
}

export async function setCurrentOrganization(orgId: string): Promise<void> {
  await Storage.write(authStatePath(CURRENT_ORG_KEY), orgId);
}

export async function clearCurrentOrganization(): Promise<void> {
  await Storage.deleteFile(authStatePath(CURRENT_ORG_KEY)).catch(
    () => undefined
  );
}
