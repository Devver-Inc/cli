export const errorMessages = {
  git: {
    spawn: "Git subprocess could not start",
    process: "Git subprocess could not complete",
    timeout: "Git subprocess timed out",
    outputLimit: "Git subprocess produced more output than allowed",
    invalidRemote:
      "Git remote must be nonempty and must not start with an option or contain control characters",
    exit: ({
      operation,
      code,
    }: {
      readonly operation: string;
      readonly code: number;
    }) => `Git ${operation} failed (exit ${code})`,
    missingRepository:
      "This folder is not a Git repository. Run git init to create one.",
    outsideWorktree: "Cannot deploy outside a Git work tree",
    unbornHead: "Devver needs a commit to deploy. Commit your changes first.",
    detachedHead: "Cannot deploy without a named Git branch",
    invalidCommit: "Git rev-parse returned an invalid commit",
    invalidCounts: "Git rev-list returned invalid ahead/behind counts",
    repositoryRequired: "Deployment requires a git repository. Aborting.",
    commitRequired: "Deployment requires at least one commit. Aborting.",
    branchRequired: "Deployment requires the branch to exist. Aborting.",
    behindRemote: "Please pull and resolve conflicts before deploying.",
  },
  config: {
    invalidYaml: ({ path }: { readonly path: string }) =>
      `Invalid YAML in ${path}`,
    invalid: ({ path }: { readonly path: string }) =>
      `Invalid devver config in ${path}`,
    multipleProjects:
      "This workspace has multiple projects. Devver can't create a local config for them yet. No config was written.",
    unknownRunCommand:
      "Devver couldn't determine how to run this project. Create .devver.yaml manually. No config was written.",
    runRequired: "A run command is required. No config was written.",
    invalidProcessCommand:
      "Process commands must be plain executable arguments without shell operators or quoting. No config was written.",
    invalidLocal:
      "Invalid local deployment configuration. No config was written.",
  },
  request: {
    validationFailed: ({ details }: { readonly details: string }) =>
      `Validation failed — ${details}`,
    field: ({
      message,
      field,
    }: {
      readonly message: string;
      readonly field: string;
    }) => `${message} (field: "${field}")`,
    failed: "Request failed",
    failedWithStatus: ({ status }: { readonly status: number }) =>
      `Request failed with status ${status}`,
  },
  backend: {
    REPO_NOT_FOUND:
      "Repository not found. It may have been deleted or the URL is incorrect.",
    DEPLOYMENT_NOT_FOUND:
      "Deployment not found. It may have been removed already.",
    DATABASE_NOT_ENABLED:
      "Database is not enabled for this project. Enable it in your project settings first.",
    USER_NOT_IN_ORGANIZATION:
      "You are not a member of this organization. Contact an admin to be added.",
    PROJECT_NOT_FOUND:
      "Project not found. Check the project ID or run 'devver project list' to see your projects.",
    PROJECT_ACCESS_DENIED:
      "You don't have access to this project. Ask a project admin to add you as a team member.",
    SOME_MEMBERS_NOT_IN_ORGANIZATION:
      "Some team members are not in the organization. All members must belong to the organization first.",
    USER_NOT_TEAM_MEMBER: "You are not a team member of this project.",
    INVALID_DATABASE_MEMORY_REQUEST:
      "Invalid database memory configuration. Memory must be at least 0.5 GB.",
    INVALID_DATABASE_CPU_REQUEST:
      "Invalid database CPU configuration. CPU cores must be at least 0.1.",
    CANNOT_DELETE_ORGANIZATION_WITH_MULTIPLE_MEMBERS:
      "Cannot delete this organization because it still has members. Remove all members first.",
    USER_MUST_HAVE_VERIFIED_EMAIL_FOR_INVITATIONS:
      "You need a verified email address to send or accept invitations.",
    CANNOT_TRANSFER_OWNERSHIP_TO_YOURSELF:
      "You cannot transfer ownership to yourself.",
    NEW_OWNER_MUST_BE_ADMINISTRATOR:
      "The new owner must be an administrator of the organization.",
    CANNOT_REMOVE_OWNER_FROM_ORGANIZATION:
      "Cannot remove the organization owner. Transfer ownership first.",
    NOT_ALLOWED_TO_REMOVE_USER:
      "You don't have permission to remove this user from the organization.",
    INVITATION_NOT_FOR_CURRENT_USER:
      "This invitation was sent to a different user.",
    ADMIN_ORGANIZATION_ROLE_NOT_FOUND:
      "The admin role is missing in the identity provider. Contact support.",
    COMMENT_ACCESS_DENIED: "You don't have access to this comment.",
    UNAUTHORIZED:
      "Authentication required. Run 'devver auth login' to sign in.",
    FORBIDDEN: "You don't have permission to perform this action.",
    INVALID_CREDENTIALS:
      "Invalid credentials. Please check your login details.",
    EMAIL_ALREADY_IN_USE: "This email is already associated with an account.",
    NOT_FOUND: "The requested resource was not found.",
    CONFLICT: "A conflict occurred — the resource may already exist.",
    UNIQUE_CONSTRAINT: "A record with this value already exists.",
    DATABASE_UNIQUE_CONSTRAINT_VIOLATION:
      "A record with this value already exists.",
    VALIDATION_ERROR: "The request contained invalid data.",
    VALIDATION_ENTITY_NOT_FOUND: "A referenced entity does not exist.",
    INVALID_ID_FORMAT: "The provided ID has an invalid format.",
    MODEL_NOT_FOUND: "The requested model was not found.",
    ERROR_GENERATING_TOKEN:
      "An internal error occurred while generating an authentication token.",
    INVALID_REFRESH_TOKEN: "Your session has expired. Please log in again.",
    POPULATION_ERROR: "An error occurred while loading related data.",
    FILE_UPLOAD_FAILED: "The file upload failed. Please try again.",
    DOCUMENT_NOT_FOUND: "The requested document does not exist.",
    INVALID_FIELD_TYPE:
      "Invalid value for a field. Check your input and try again.",
    MONGO_ERROR: "A database error occurred. Please try again later.",
    UNKNOWN_DATABASE_ERROR:
      "An unexpected database error occurred. Please contact support.",
    INSTALL_ERROR:
      "Failed to install dependencies during deployment. Check your install command.",
    BUILD_ERROR:
      "Failed to build the project during deployment. Check your build command.",
    PROCESS_ERROR: "Failed to start the process during deployment.",
    NGINX_ERROR: "Failed to configure nginx during deployment.",
    PORT_CONFLICT: "A port conflict occurred during deployment.",
    DEPLOY_ERROR: "Deployment failed. Try again or contact support.",
    REPO_CREATE_FAILED:
      "Failed to create repository. Check the name and try again.",
    PM2_START_FAILED:
      "Failed to start the process. The process name may be incorrect.",
    PM2_STOP_FAILED:
      "Failed to stop the process. The process name may be incorrect.",
    PM2_RESTART_FAILED:
      "Failed to restart the process. The process name may be incorrect.",
    MONGO_INSTANCE_UNREACHABLE:
      "The MongoDB instance is currently unreachable. Try again later.",
    MONGO_DATABASES_FETCH_FAILED:
      "Failed to fetch databases from MongoDB. Try again later.",
  },
} as const;
