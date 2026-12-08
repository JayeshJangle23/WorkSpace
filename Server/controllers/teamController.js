const prisma = require("../config/db");
const { cacheGet, cacheSet, cacheDel, cacheDelPattern, TTL, KEYS } = require("../config/redis");
const {
  validateAllowedKeys,
  validateId,
  validateString,
} = require("../utils/inputValidation");

const validateTeamFields = (body, { partial = false } = {}) => {
  const allowedKeysError = validateAllowedKeys(body, ["name", "managerId", "description"]);
  if (allowedKeysError) return allowedKeysError;
  if (partial && Object.keys(body).length === 0) {
    return "Provide at least one field to update";
  }

  const nameError = body.name !== undefined || !partial
    ? validateString(body.name, "Team name", {
        required: true,
        minLength: 1,
        maxLength: 100,
      })
    : null;
  if (nameError) return nameError;

  const descriptionError = validateString(body.description, "Description", {
    maxLength: 1000,
  });
  if (descriptionError) return descriptionError;

  if (body.managerId !== undefined || !partial) {
    return validateId(body.managerId, "Manager ID");
  }
  return null;
};

const createTeam = async (req, res) => {
  try {
    const { name, managerId, description } = req.body;

    const validationError = validateTeamFields(req.body);
    if (validationError) return res.status(400).json({ message: validationError });

    const existingUser = await prisma.user.findUnique({
      where: { id: managerId },
    });

    if (!existingUser || existingUser.role !== "MANAGER" || !existingUser.isActive) {
      return res.status(400).json({
        message: "Choose an active manager account",
      });
    }

    const team = await prisma.team.create({
      data: {
        name: name.trim(),
        managerId,
        description: description?.trim() || null,
      },
    });

    await cacheDelPattern("teams:*");
    await cacheDelPattern("dashboard:*");

    return res.status(201).json({
      message: "Team created successfully",
      team,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to create team",
      error: error.message,
    });
  }
};

const getTeams = async (req, res) => {
  try {
    const { id: userId, role } = req.user;

    const cacheKey = KEYS.teams(role, userId);
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json({ teams: cached });
    }

    let where = {};

    if (role === "MANAGER") {
      where = {
        OR: [
          { managerId: userId },
          { members: { some: { userId } } },
        ],
      };
    }
    
    else if (role === "EMPLOYEE") {
      where = {
        members: { some: { userId } },
      };
    }

    const teams = await prisma.team.findMany({
      where,
      include: {
        manager: {
          select: {
            id: true,
            fullName: true,
            email: true,
            avatarUrl: true,
          },
        },
        _count: {
          select: {
            members: true,
            tasks: true,
          },
        },
      },
    });

    await cacheSet(cacheKey, teams, TTL.TEAMS);
    return res.status(200).json({ teams });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch teams",
      error: error.message,
    });
  }
};

const getTeamById = async (req, res) => {
  try {
    const teamId = req.params.teamId;
    const { role } = req.user;

    const cacheKey = KEYS.team(teamId);
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json({ team: cached });
    }

    const include = {
      manager: {
        select: {
          id: true,
          fullName: true,
          email: true,
          avatarUrl: true,
        },
      },
      _count: {
        select: {
          members: true,
          tasks: true,
        },
      },
    };

    if (role === "ADMIN" || role === "MANAGER") {
      include.members = {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              avatarUrl: true,
            },
          },
        },
      };
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include,
    });

    if (!team) {
      return res.status(404).json({
        message: "Team not found",
      });
    }

    await cacheSet(cacheKey, team, TTL.TEAMS);
    return res.status(200).json({ team });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch team",
      error: error.message,
    });
  }
};

const editTeam = async (req, res) => {
  try {
    const teamId = req.params.teamId;
    const { name, description, managerId } = req.body;
    const validationError = validateTeamFields(req.body, { partial: true });
    if (validationError) return res.status(400).json({ message: validationError });

    const existingTeam = await prisma.team.findUnique({
      where: { id: teamId },
    });

    if (!existingTeam) {
      return res.status(404).json({
        message: "Team not found",
      });
    }

    if (managerId) {
      const manager = await prisma.user.findUnique({
        where: { id: managerId },
      });

      if (!manager || manager.role !== "MANAGER" || !manager.isActive) {
        return res.status(400).json({
          message: "Choose an active manager account",
        });
      }
    }

    const data = {};

    if (name !== undefined) data.name = name.trim();
    if (description !== undefined) {
      data.description = description === null ? null : description.trim() || null;
    }
    if (managerId !== undefined) data.managerId = managerId;

    const team = await prisma.team.update({
      where: { id: teamId },
      data,
    });

    await cacheDel(KEYS.team(teamId));
    await cacheDelPattern("teams:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Team updated successfully",
      team,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to update team",
      error: error.message,
    });
  }
};

const deleteTeam = async (req, res) => {
  try {
    const teamId = req.params.teamId;

    const team = await prisma.team.findUnique({
      where: { id: teamId },
    });

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    await prisma.$transaction(async (tx) => {
      await tx.task.deleteMany({
        where: { teamId },
      });

      await tx.teamMember.deleteMany({
        where: { teamId },
      });

      await tx.team.delete({
        where: { id: teamId },
      });
    });

    await cacheDel(KEYS.team(teamId), KEYS.teamMembers(teamId));
    await cacheDelPattern("teams:*");
    await cacheDelPattern("tasks:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Team deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to delete team",
      error: error.message,
    });
  }
};

const createTeamMembers = async (req, res) => {
  try {
    const { teamId } = req.params;
    const { userId } = req.body;

    const validationError =
      validateAllowedKeys(req.body, ["userId"]) || validateId(userId, "User ID");
    if (validationError) return res.status(400).json({ message: validationError });

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.role !== "EMPLOYEE" || !user.isActive) {
      return res.status(400).json({
        message: "Choose an active employee account",
      });
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
    });

    if (!team) {
      return res.status(404).json({
        message: "Team not found",
      });
    }

    const existingMember = await prisma.teamMember.findUnique({
      where: {
        teamId_userId: {
          teamId,
          userId,
        },
      },
    });

    if (existingMember) {
      return res.status(409).json({
        message: "User is already a member of this team",
      });
    }

    const teamMember = await prisma.teamMember.create({
      data: {
        teamId,
        userId,
      },
    });

    await cacheDel(KEYS.team(teamId), KEYS.teamMembers(teamId));
    await cacheDelPattern("teams:*");
    await cacheDelPattern("dashboard:*");

    return res.status(201).json({
      message: "Team member added successfully",
      teamMember,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to add team member",
      error: error.message,
    });
  }
};

const deleteTeamMember = async (req, res) => {
  try {
    const { teamId, userId } = req.params;

    const member = await prisma.teamMember.findUnique({
      where: {
        teamId_userId: {
          teamId,
          userId,
        },
      },
    });

    if (!member) {
      return res.status(404).json({
        message: "Team member not found",
      });
    }

    await prisma.teamMember.delete({
      where: {
        teamId_userId: {
          teamId,
          userId,
        },
      },
    });

    await cacheDel(KEYS.team(teamId), KEYS.teamMembers(teamId));
    await cacheDelPattern("teams:*");
    await cacheDelPattern("dashboard:*");

    return res.status(200).json({
      message: "Team member removed successfully",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to remove team member",
      error: error.message,
    });
  }
};

const getTeamMembers = async (req, res) => {
  try {
    const { teamId } = req.params;

    if (!teamId) {
      return res.status(400).json({
        message: "Team ID is required",
      });
    }

    const cacheKey = KEYS.teamMembers(teamId);
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
    });

    if (!team) {
      return res.status(404).json({
        message: "Team not found",
      });
    }

    const teamMembers = await prisma.teamMember.findMany({
      where: { teamId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });

    const result = {
      message: "Team members fetched successfully",
      count: teamMembers.length,
      members: teamMembers.map((member) => member.user),
    };

    await cacheSet(cacheKey, result, TTL.TEAMS);
    return res.status(200).json(result);
  } catch (error) {
    console.error("Get team members error:", error);

    return res.status(500).json({
      message: "Internal server error",
    });
  }
};

module.exports = {
  createTeam,
  getTeams,
  getTeamById,
  editTeam,
  deleteTeam,
  createTeamMembers,
  deleteTeamMember,
  getTeamMembers,
};
