const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const THUMB_DIR = path.join(UPLOADS_DIR, 'thumb');
const FULL_DIR = path.join(UPLOADS_DIR, 'full');

// Ensure directories exist
[THUMB_DIR, FULL_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

/**
 * Process uploaded image: resize to two sizes, convert to WebP.
 * @param {string} inputPath - Path to raw uploaded file
 * @param {string} baseName - Filename without extension
 * @returns {Promise<{thumb: string, full: string}>} Relative URL paths
 */
async function processImage(inputPath, baseName) {
  const thumbPath = path.join(THUMB_DIR, `${baseName}.webp`);
  const fullPath = path.join(FULL_DIR, `${baseName}.webp`);
    
  await sharp(inputPath)
    .resize(1920, null, { withoutEnlargement: true, fit: 'inside' })
    .webp({ quality: 85 })
    .toFile(fullPath);

  // Thumbnail: max 800px wide, quality 80
  await sharp(inputPath)
    .resize(800, null, { withoutEnlargement: true, fit: 'inside' })
    .webp({ quality: 80 })
    .toFile(thumbPath);

  // Remove original raw upload
  if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);

  return {
    thumb: `/uploads/thumb/${baseName}.webp`,
    full: `/uploads/full/${baseName}.webp`,
  };
}

/**
 * Delete both processed versions of an image.
 * @param {string} imageUrl - e.g. "/uploads/full/gallery-123.webp"
 */
function deleteProcessedImages(imageUrl) {
  if (!imageUrl) return;
  const thumbUrl = imageUrl.replace('/uploads/full/', '/uploads/thumb/');
  [imageUrl, thumbUrl].forEach(u => {
    const p = path.join(__dirname, '..', u);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  });
}

module.exports = { processImage, deleteProcessedImages };
