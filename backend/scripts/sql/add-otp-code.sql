-- Readable OTP next to the existing hash. expiresAt is already on emailotp.
ALTER TABLE `emailotp`
  ADD COLUMN `code` VARCHAR(16) NULL AFTER `purpose`;
