const cloudinary = require("cloudinary").v2

function logCloudinaryFailure(operation, resourceType, error) {
  const status = error?.http_code
  const metadata = { operation, resourceType }
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    metadata.httpStatus = status
  }
  console.error("Cloudinary operation failed", metadata)
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
})

/**
 * Uploads an image buffer to Cloudinary using upload_stream
 * @param {Buffer} buffer - File buffer
 * @param {string} publicId - The destination public_id
 */
const uploadImage = (buffer, publicId) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: "image",
        public_id: publicId,
        overwrite: true,
      },
      (error, result) => {
        if (error) {
          logCloudinaryFailure("upload", "image", error)
          return reject(new Error("Failed to upload image to Cloudinary"))
        }
        resolve(result)
      },
    )
    uploadStream.end(buffer)
  })
}

/**
 * Uploads a PDF buffer to Cloudinary using upload_stream
 * @param {Buffer} buffer - File buffer
 * @param {string} publicId - The destination public_id
 */
const uploadPdf = (buffer, publicId) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: "raw",
        public_id: publicId,
        overwrite: false,
        timeout: 45_000,
      },
      (error, result) => {
        if (error) {
          logCloudinaryFailure("upload", "raw", error)
          return reject(new Error("Failed to upload PDF to Cloudinary"))
        }
        if (result?.public_id !== publicId || result.existing || result.overwritten) {
          return reject(new Error("Unexpected PDF upload result"))
        }
        resolve(result)
      },
    )
    uploadStream.once("error", error => {
      logCloudinaryFailure("upload", "raw", error)
      reject(new Error("Failed to upload PDF to Cloudinary"))
    })
    uploadStream.end(buffer)
  })
}

/**
 * Deletes an image from Cloudinary
 * @param {string} publicId - The public_id of the image to delete
 */
const deleteImage = async (publicId) => {
  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      invalidate: true,
    })
    if (result.result !== "ok" && result.result !== "not found") {
      throw new Error(`Unexpected result from Cloudinary: ${result.result}`)
    }
    return true
  } catch (error) {
    logCloudinaryFailure("delete", "image", error)
    throw new Error("Failed to delete image from Cloudinary")
  }
}

/**
 * Deletes a PDF (raw resource) from Cloudinary
 * @param {string} publicId - The public_id of the PDF to delete
 */
const deletePdf = async (publicId) => {
  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: "raw",
      invalidate: true,
    })
    if (result.result !== "ok" && result.result !== "not found") {
      throw new Error(`Unexpected result from Cloudinary: ${result.result}`)
    }
    return true
  } catch (error) {
    logCloudinaryFailure("delete", "raw", error)
    throw new Error("Failed to delete PDF from Cloudinary")
  }
}

/**
 * Generate a Cloudinary URL for an asset
 * @param {string} publicId
 * @param {string} resourceType - "image" or "raw"
 */
const getCloudinaryUrl = (publicId, resourceType) => {
  return cloudinary.url(publicId, { resource_type: resourceType, secure: true })
}

module.exports = {
  uploadImage,
  uploadPdf,
  deleteImage,
  deletePdf,
  getCloudinaryUrl,
}
