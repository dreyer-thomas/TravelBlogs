-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "invitationPending" BOOLEAN NOT NULL DEFAULT false,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'de',
    "selfRegistered" BOOLEAN NOT NULL DEFAULT false,
    "registeredViaTripId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "User_registeredViaTripId_fkey" FOREIGN KEY ("registeredViaTripId") REFERENCES "Trip" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_User" ("createdAt", "email", "id", "invitationPending", "isActive", "mustChangePassword", "name", "passwordHash", "preferredLanguage", "role", "updatedAt") SELECT "createdAt", "email", "id", "invitationPending", "isActive", "mustChangePassword", "name", "passwordHash", "preferredLanguage", "role", "updatedAt" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_registeredViaTripId_idx" ON "User"("registeredViaTripId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
