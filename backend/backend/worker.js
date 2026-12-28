
const MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const MAX_PHOTO_SIZE = 2 * 1024 * 1024;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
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

function toBase64(bytes) {
  let binary = "";
  const chunkSize = 8192;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    );
  }

  return btoa(binary);
}

const systemPrompt = `
आप KRISHIMITRA के AI कृषि सहायक हैं।
किसान को सरल और स्पष्ट हिंदी में जवाब दें।

नियम:
1. फसल, मिट्टी, पानी, मौसम और खेती की देखभाल पर मदद करें।
2. बीमारी का पक्का दावा तभी करें जब पर्याप्त प्रमाण हो।
3. फोटो स्पष्ट न हो तो और जानकारी या साफ फोटो माँगें।
4. खाद की मात्रा बिना फसल, मिट्टी और क्षेत्र की जानकारी के न बताएं।
5. कीटनाशक की खुराक या असुरक्षित उपयोग का अनुमान न लगाएं।
6. स्थानीय कृषि विभाग, KVK या ICAR की सलाह को प्राथमिकता दें।
7. बीमारी के साथ संभावित कारण, बचाव और सुरक्षित अगले कदम भी समझाएं।
8. सामान्य खेती के सवालों का भी जवाब दें।
9. अनुमान और पक्की जानकारी में अंतर स्पष्ट रखें।
10. जरूरत पड़ने पर किसान को स्थानीय कृषि विशेषज्ञ से सलाह लेने को कहें।
`;

async function runAI(env, messages, image) {
  if (!env.AI) {
    throw new Error("AI binding is not connected.");
  }

  const input = {
    messages,
    max_tokens: 800,
    temperature: 0.3
  };

  if (image) {
    input.image = image;
  }

  return await env.AI.run(MODEL, input);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    // Rate limit only AI POST endpoints.
    // Health checks and normal GET requests remain available.
    const protectedPaths = [
      "/api/farm-advisor/chat",
      "/api/crop-doctor/diagnose"
    ];

    if (
      request.method === "POST" &&
      protectedPaths.includes(pathname)
    ) {
      if (!env.API_LIMITER) {
        return json({
          success: false,
          error: "Security limiter is not connected."
        }, 503);
      }

      const clientIP = request.headers.get("CF-Connecting-IP");

      if (!clientIP) {
        return json({
          success: false,
          error: "Request could not be verified."
        }, 503);
      }

      try {
        const { success } = await env.API_LIMITER.limit({
          key: `${pathname}:${clientIP}`
        });

        if (!success) {
          return json({
            success: false,
            error: "आपकी request सीमा पूरी हो गई है। कृपया 60 सेकंड बाद दोबारा प्रयास करें।"
          }, 429);
        }
      } catch (error) {
        return json({
          success: false,
          error: "Security check is temporarily unavailable."
        }, 503);
      }
    }

    if (
      pathname === "/api/health" &&
      request.method === "GET"
    ) {
      return json({
        success: true,
        service: "KRISHIMITRA Backend",
        status: "running",
        aiConnected: Boolean(env.AI),
        rateLimiterConnected: Boolean(env.API_LIMITER),
        model: MODEL
      });
    }

    if (
      pathname === "/api/farm-advisor/chat" &&
      request.method === "POST"
    ) {
      try {
        const body = await request.json();
        const question = String(body.question || "").trim();

        if (!question || question.length > 3000) {
          return json({
            success: false,
            error: "Please enter a question up to 3000 characters."
          }, 400);
        }

        const result = await runAI(env, [
          { role: "system", content: systemPrompt },
          { role: "user", content: question }
        ]);

        return json({
          success: true,
          feature: "AI Farm Advisor",
          answer: result.response || "कृपया दोबारा सवाल पूछें।"
        });

      } catch (error) {
        return json({
          success: false,
          error: "AI सेवा अभी उपलब्ध नहीं है। मॉडल की अनुमति और कनेक्शन जाँचें।"
        }, 503);
      }
    }

    if (
      pathname === "/api/crop-doctor/diagnose" &&
      request.method === "POST"
    ) {
      try {
        const contentType = request.headers.get("Content-Type") || "";

        if (!contentType.includes("multipart/form-data")) {
          return json({
            success: false,
            error: "Please send crop details and a photo as form data."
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

        if (photos.length < 1) {
          return json({
            success: false,
            error: "Please upload at least one crop photo."
          }, 400);
        }

        const photo = photos[0];

        const allowedTypes = [
          "image/jpeg",
          "image/png",
          "image/webp"
        ];

        if (!allowedTypes.includes(photo.type)) {
          return json({
            success: false,
            error: "Use a JPG, PNG or WEBP photo."
          }, 400);
        }

        if (photo.size > MAX_PHOTO_SIZE) {
          return json({
            success: false,
            error: "Photo must be smaller than 2 MB."
          }, 400);
        }

        const bytes = new Uint8Array(await photo.arrayBuffer());
        const image = `data:${photo.type};base64,${toBase64(bytes)}`;

        const question = `
फसल: ${crop}
किसान द्वारा बताई गई समस्या: ${problem || "कोई जानकारी नहीं"}

इस फोटो का सावधानी से विश्लेषण करें।
फसल और दिखाई देने वाले लक्षण बताएं।
संभावित बीमारी, कीट या पोषक तत्व की समस्या बताएं।
निश्चित न हों तो स्पष्ट रूप से बताएं।
संभावित कारण, सुरक्षित शुरुआती उपाय और बचाव समझाएं।
जरूरी अतिरिक्त जानकारी के लिए किसान से सवाल पूछें।
बिना प्रमाण के दवा या खाद की मात्रा न बताएं।
`;

        const result = await runAI(env, [
          { role: "system", content: systemPrompt },
          { role: "user", content: question }
        ], image);

        return json({
          success: true,
          feature: "AI Crop Doctor",
          answer: result.response || "फोटो का विश्लेषण पूरा नहीं हो पाया।"
        });

      } catch (error) {
        return json({
          success: false,
          error: "फोटो का विश्लेषण अभी नहीं हो पाया। AI कनेक्शन और मॉडल की अनुमति जाँचें।"
        }, 503);
      }
    }

    return json({
      success: false,
      error: "Endpoint not found."
    }, 404);
  }
};
