const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function resetUserTable() {
  try {
    const keepUserId = process.env.KEEP_USER_ID; // Optionally keep a specific user

    if (keepUserId) {
      // Delete all logs except for the user to keep
      console.log('Deleting related logs...');
      const deletedLogs = await prisma.log.deleteMany({
        where: {
          userId: { not: keepUserId }
        }
      });
      console.log(`Successfully deleted ${deletedLogs.count} logs.`);

      // Delete all restocks except for the user to keep
      console.log('Deleting related restocks...');
      const deletedRestocks = await prisma.restock.deleteMany({
        where: {
          userId: { not: keepUserId }
        }
      });
      console.log(`Successfully deleted ${deletedRestocks.count} restocks.`);

      // Delete all business settings updated by users except the one to keep
      console.log('Clearing business settings updatedBy references...');
      await prisma.businessSettings.updateMany({
        where: {
          updatedById: { not: keepUserId }
        },
        data: {
          updatedById: null
        }
      });

      // Delete all users except the one to keep
      console.log('Deleting users...');
      const deleted = await prisma.user.deleteMany({
        where: {
          id: { not: keepUserId }
        }
      });
      console.log(`Successfully deleted ${deleted.count} users.`);
    } else {
      // Delete all related data
      console.log('Deleting all logs...');
      await prisma.log.deleteMany({});
      
      console.log('Deleting all restocks...');
      await prisma.restock.deleteMany({});
      
      console.log('Clearing business settings updatedBy references...');
      await prisma.businessSettings.updateMany({
        data: {
          updatedById: null
        }
      });
      
      console.log('Deleting all users...');
      const deleted = await prisma.user.deleteMany({});
      console.log(`Successfully deleted ${deleted.count} users.`);
    }
    
    console.log('User table reset completed successfully!');
  } catch (error) {
    console.error('Error resetting user table:', error);
  } finally {
    await prisma.$disconnect();
  }
}

// Run the reset function
resetUserTable();