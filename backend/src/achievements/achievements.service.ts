import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class AchievementsService {
  private readonly logger = new Logger(AchievementsService.name);

  constructor(private prisma: PrismaService) {}

  // Grants FIRST_WIN once the user has at least one recorded win. Called by
  // MatchesService after the match is saved, so the new win is counted.
  async checkFirstWin(userId: number) {
    try {
      const totalWins = await this.prisma.matchHistory.count({
        where: { result: `WINNER_ID_${userId}` },
      });
      if (totalWins < 1) return null;

      // skipDuplicates makes the grant idempotent: count is 0 if the user
      // already had it, even when two wins are saved at the same time
      const { count } = await this.prisma.userAchievement.createMany({
        data: { userId, achievementId: 'FIRST_WIN' },
        skipDuplicates: true,
      });
      if (count === 0) return null;

      this.logger.log(`User ${userId} unlocked FIRST_WIN`);
      return {
        id: 'FIRST_WIN',
        title: 'First Blood!',
        description: 'Win your first match in online mode.',
        icon: '🥇',
      };
    } catch (error) {
      this.logger.error('Failed to check the first win achievement', error);
      return null;
    }
  }

  // Check if you have the first friend achievement
  async checkFirstFriend(userId: number) {
    try {
      // Check if we already have the medal
      const alreadyHas = await this.prisma.userAchievement.findUnique({
        where: {
          userId_achievementId: { userId, achievementId: 'FIRST_FRIEND' },
        },
      });

      if (alreadyHas) return null;

      // Count how many friends do we have
      const totalFriends = await this.prisma.friendRequest.count({
        where: {
          status: 'ACCEPTED',
          OR: [{ senderId: userId }, { receiverId: userId }],
        },
      });

      if (totalFriends > 0) {
        this.logger.log(`👋 Saving the first friend achievement ${userId}!`);
        await this.prisma.userAchievement.create({
          data: {
            userId: userId,
            achievementId: 'FIRST_FRIEND',
          },
        });

        return {
          id: 'FIRST_FRIEND',
          title: 'Friends Forever',
          description: 'Add a friend to your list',
          icon: '👋',
        };
      }

      return null;
    } catch (error) {
      this.logger.error('Failed to check the first friend achievement', error);
      return null;
    }
  }

  // Check if you have the GrandMaster achievement
  async checkGrandMaster(userId: number, currentElo: number) {
    try {
      // If the elo is lower we return null
      if (currentElo < 1800) return null;

      // Check if you already have the achievement
      const alreadyHas = await this.prisma.userAchievement.findUnique({
        where: {
          userId_achievementId: { userId, achievementId: 'GRAND_MASTER' },
        },
      });

      if (alreadyHas) return null;

      // Save the stats if you achieved the elo for the first time
      this.logger.log(`The user ${userId} got grand master`);
      await this.prisma.userAchievement.create({
        data: {
          userId: userId,
          achievementId: 'GRAND_MASTER',
        },
      });

      return {
        id: 'GRAND_MASTER',
        title: 'Grand Master',
        description: 'Achieve 1800 elo for the first time',
        icon: '⚔️',
      };
    } catch (error) {
      this.logger.error('Failed to check grand master', error);
      return null;
    }
  }

  // Get all unlocked achievements
  async getUserUnlockedAchievements(userId: number): Promise<string[]> {
    try {
      const records = await this.prisma.userAchievement.findMany({
        where: { userId: userId },
      });

      return records.map((record) => record.achievementId);
    } catch (error) {
      this.logger.error('Failed to get the achievements', error);
      return [];
    }
  }
}
