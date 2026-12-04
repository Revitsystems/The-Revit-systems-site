const scrollBlogRow = document.getElementById("scrollBlogRow");

const homeFallbackImg =
  "https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=600&q=80";

const escapeHomeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const safeHomeImg = (url) => {
  if (typeof url !== "string" || !url.trim()) return homeFallbackImg;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.href
      : homeFallbackImg;
  } catch {
    return homeFallbackImg;
  }
};

// Helper: truncate summary to N words
const truncateText = (text, maxWords = 25) => {
  if (!text) return "";
  const words = text.trim().split(/\s+/);
  return words.length > maxWords
    ? words.slice(0, maxWords).join(" ") + "..."
    : text;
};

// Fetch limited published posts (latest 6)
const loadRecentPosts = async (limit = 6, category = "All") => {
  if (!scrollBlogRow) return;

  try {
    const params = new URLSearchParams({
      status: "published",
      limit: String(limit),
      offset: "0",
    });
    if (category && category !== "All") {
      params.append("categories", category);
    }

    const res = await fetch(`${window.baseURL}/posts?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    const posts = Array.isArray(data.posts) ? data.posts : [];

    if (posts.length === 0) {
      scrollBlogRow.innerHTML = "<p>No posts available right now.</p>";
      return;
    }

    scrollBlogRow.innerHTML = "";

    posts.forEach((raw) => {
      const post = {
        ...raw,
        cover_image_url: raw.featured_image || raw.cover_image_url || "",
        category: raw.category || "Article",
      };
      const shortExcerpt = truncateText(post.excerpt || "", 25);
      const slugParam = post.slug
        ? `?slug=${encodeURIComponent(post.slug)}`
        : "";
      const postHref = `./pages/builders-digest-post.html${slugParam}`;
      const imgUrl = safeHomeImg(post.cover_image_url);

      const article = document.createElement("article");
      article.classList.add("blog-card");

      article.innerHTML = `
        <div class="image-frame">
          <img
            src="${escapeHomeHtml(imgUrl)}"
            alt="${escapeHomeHtml(post.title)}"
            loading="lazy"
          />
        </div>
        <div class="blog-card-content">
          <div class="tag">${escapeHomeHtml(post.category)}</div>
          <h3 class="card-heading">${escapeHomeHtml(post.title)}</h3>
          <p class="summary">${escapeHomeHtml(shortExcerpt)}</p>
          <a href="${escapeHomeHtml(postHref)}" class="read-more">Read Blog</a>
        </div>
      `;

      const imgEl = article.querySelector("img");
      if (imgEl) {
        imgEl.addEventListener("error", () => {
          imgEl.src = homeFallbackImg;
        });
      }

      article.addEventListener("click", (e) => {
        e.preventDefault();
        try {
          localStorage.setItem("selectedPost", JSON.stringify(post));
        } catch {
          // ignore storage quota errors
        }
        window.location.href = postHref;
      });

      scrollBlogRow.appendChild(article);
    });
  } catch (err) {
    console.error("Error loading recent posts:", err);
    scrollBlogRow.innerHTML = "<p>Failed to load posts.</p>";
  }
};

loadRecentPosts();

const demoInput = document.getElementById("demoInput");
const demoBtn = document.getElementById("demoBtn");
const whatsappNumber = "2348061704042";

if (demoBtn && demoInput) {
  demoBtn.addEventListener("click", () => {
    const userMessage = demoInput.value.trim();

    if (!userMessage) {
      alert("Please describe what you want before requesting a demo.");
      return;
    }

    const encodedMessage = encodeURIComponent(
      `Hello Revit Systems 👋,\n\nI'd like to request a demo.\n\nHere's what I'm looking for:\n"${userMessage}"`
    );
    const whatsappLink = `https://wa.me/${whatsappNumber}?text=${encodedMessage}`;
    window.open(whatsappLink, "_blank", "noopener,noreferrer");
  });
}

const subscribeBtn = document.getElementById("subscribeBtn");
const newsForm = document.getElementById("newsForm");

if (newsForm && subscribeBtn) {
  newsForm.addEventListener("submit", () => {
    subscribeBtn.disabled = true;
    subscribeBtn.innerHTML = `
  <span class="spinner"></span>
  Subscribing...
`;

    setTimeout(() => {
      subscribeBtn.disabled = false;
      subscribeBtn.innerHTML = "Subscribe";
    }, 10000);
  });
}

const homeConsultBtn = document.getElementById("consultBtn");
if (homeConsultBtn) {
  homeConsultBtn.addEventListener("click", () => {
    homeConsultBtn.disabled = true;
    homeConsultBtn.innerHTML = `
  <span class="spinner"></span>
  Loading...
`;
  });
}
