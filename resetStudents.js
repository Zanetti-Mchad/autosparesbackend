const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function resetStudentsTable() {
  try {
    // Delete all student records
    const deleted = await prisma.student.deleteMany({});
    console.log(`Successfully deleted ${deleted.count} students.`);
  } catch (error) {
    console.error('Error resetting students table:', error);
  } finally {
    await prisma.$disconnect();
  }
}

resetStudentsTable();