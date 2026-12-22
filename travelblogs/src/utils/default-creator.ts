import { hash } from "bcryptjs";

import { prisma } from "./db";

// Moved unchanged from src/app/api/users/route.ts (Story 19.1): the comments API needs the
// env-managed creator to have a `User` row before it can be a comment's author.
const readCreatorConfig = () => {
  const email = process.env.CREATOR_EMAIL?.trim() ?? "";
  const password = process.env.CREATOR_PASSWORD?.trim() ?? "";

  if (!email || !password) {
    return null;
  }

  return { email, password };
};

export const ensureDefaultCreator = async () => {
  const creatorConfig = readCreatorConfig();
  if (!creatorConfig) {
    return null;
  }

  const existing = await prisma.user.findUnique({
    where: { id: "creator" },
  });

  if (!existing) {
    const passwordHash = await hash(creatorConfig.password, 12);
    return prisma.user.create({
      data: {
        id: "creator",
        email: creatorConfig.email,
        name: "Default creator",
        role: "creator",
        passwordHash,
      },
    });
  }

  if (
    existing.email !== creatorConfig.email ||
    existing.name !== "Default creator" ||
    existing.role !== "creator"
  ) {
    return prisma.user.update({
      where: { id: "creator" },
      data: {
        email: creatorConfig.email,
        name: "Default creator",
        role: "creator",
      },
    });
  }

  return existing;
};
