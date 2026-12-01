import LogtoClient, { UserScope } from "@logto/node";

import { Storage } from "../storage";
import { authConfiguration, authStatePath } from "./configuration";

const logtoPath = (key: string) => authStatePath(`logto/${key}`);

const storage = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      if (!(await Storage.fileExists(logtoPath(key)))) {
        return null;
      }
      return await Storage.readToString(logtoPath(key));
    } catch {
      return null;
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    await Storage.write(logtoPath(key), value);
  },
  removeItem: async (key: string): Promise<void> => {
    await Storage.deleteFile(logtoPath(key)).catch(() => undefined);
  },
};

export function createLogtoClient(onNavigate?: (url: string) => void) {
  const { appId, endpoint, resources } = authConfiguration();
  return new LogtoClient(
    {
      appId,
      endpoint,
      scopes: [
        UserScope.Organizations,
        UserScope.Email,
        UserScope.Profile,
        UserScope.OrganizationRoles,
        UserScope.Roles,
        UserScope.CustomData,
      ],
      resources,
    },
    {
      navigate: (url) => {
        onNavigate?.(url);
      },
      storage,
    }
  );
}
