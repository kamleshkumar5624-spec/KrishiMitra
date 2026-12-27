
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const MAX_PHOTOS = 4;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({
        success: true,
        service: "KRISHIMITRA Backend",
        status: "running",
        aiConnected: false,
        message: "Backend foundation is ready."
      });
    }

    if (
      url.pathname === "/api/crop-doctor/diagnose" &&
      request.method === "POST"
    ) {
      try {
        const contentType = request.headers.get("Content-Type") || "";

        if (!contentType.includes("multipart/form-data")) {
          return json({
            success: false,
            error: "Please send crop information and photos as form data."
          }, 400);
        }

        const form = await request.formData();

        const crop = String(form.get("crop") || "").trim();
        const problem = String(form.get("problem") || "").trim();

        const photos = [
          ...form.getAll("photos"),
          ...form.getAll("images")
        ].filter(item => item instanceof File && item.size > 0);

        if (!crop) {
          return json({
            success: false,
            error: "Crop name is required."
          }, 400);
        }

        if (photos.length < 1 || photos.length > MAX_PHOTOS) {
          return json({
            success: false,
            error: "Please upload between 1 and 4 photos."
          }, 400);
        }

        const allowedTypes = [
          "image/jpeg",
          "image/png",
          "image/webp",
          "image/heic",
          "image/heif"
        ];

        for (const photo of photos) {
          if (!allowedTypes.includes(photo.type)) {
            return json({
              success: false,
              error: "Unsupported photo format."
            }, 400);
          }

          if (photo.size > MAX_PHOTO_SIZE) {
            return json({
              success: false,
              error: "Each photo must be smaller than 5 MB."
            }, 400);
          }
        }

        return json({
          success: false,
          status: "ai_not_connected",
          message: "Photo validation successful. AI diagnosis service is not connected yet.",
          received: {
            crop,
            problem,
            photoCount: photos.length
          }
        }, 501);

      } catch (error) {
        return json({
          success: false,
          error: "Unable to process this request."
        }, 500);
      }
    }

    return json({
      success: false,
      error: "Endpoint not found."
    }, 404);
  }
};
