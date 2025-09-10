-- AlterTable
ALTER TABLE `orders` ADD COLUMN `paymentStatus` VARCHAR(50) NOT NULL DEFAULT 'Pending';
