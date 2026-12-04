const BASE_URL = window.baseURL;
const LOGIN_URL = "../pages/login.html"; // set once, use everywhere

// Access token lives in memory only — never in localStorage
let accessToken = null;

let _refreshInFlight = null;

const authFetch = async (url, options = {}) => {
  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (accessToken) {
    headers["Authorization"] = `Bearer ${accessToken}`;
  }

  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers,
  });

  if (response.status === 401) {
    const refreshed = await API.refreshToken();
    if (!refreshed) return response; // refreshToken already redirected to login (if not already there)

    // Retry the original request with the new token
    return fetch(url, {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        ...options.headers,
      },
    });
  }

  return response;
};

const API = {
  refreshToken: (retriesLeft = 1) => {
    if (_refreshInFlight) return _refreshInFlight;

    _refreshInFlight = API._doRefreshToken(retriesLeft).finally(() => {
      _refreshInFlight = null;
    });

    return _refreshInFlight;
  },

  _doRefreshToken: async (retriesLeft = 1) => {
    try {
      const response = await fetch(`${BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });

      if (response.ok) {
        const data = await response.json();
        accessToken = data.accessToken;
        return true;
      }

      if (response.status === 401 || response.status === 403) {
        const onLoginPage = window.location.pathname.includes("login.html");
        if (!onLoginPage) {
          window.location.href = LOGIN_URL;
        }
        return false;
      }
      if (retriesLeft > 0) {
        await new Promise((r) => setTimeout(r, 1000));
        return API._doRefreshToken(retriesLeft - 1);
      }

      console.error("Refresh failed after retry:", response.status);
      return false;
    } catch (err) {
      if (retriesLeft > 0) {
        await new Promise((r) => setTimeout(r, 1000));
        return API._doRefreshToken(retriesLeft - 1);
      }
      console.error("Refresh network error:", err);
      return false;
    }
  },

  login: async (email, password) => {
    const response = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Login failed");
    }

    accessToken = data.accessToken;
    return data;
  },

  logout: async () => {
    try {
      await authFetch(`${BASE_URL}/auth/logout`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    } catch {
      // Proceed with local cleanup even if the server call fails
    } finally {
      accessToken = null;
      Cache.clear(); // wipe all cached data on logout
      window.location.href = LOGIN_URL;
    }
  },

  // "Who am I" — cached for the session duration
  // force=true bypasses the cache (used by the profile reload button)
  getCurrentUser: async (force = false) => {
    const key = "currentUser";
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const response = await authFetch(`${BASE_URL}/auth/me`);
    if (!response.ok) throw new Error("Failed to fetch current user");
    const data = await response.json();
    Cache.set(key, data, "currentUser");
    return data;
  },

  // Real self-service profile update — was previously entirely fake
  // (the old saveProfile() only touched AppState in memory and always
  // showed a success toast, nothing was ever persisted).
  updateProfile: async (updates) => {
    const body = {};
    if (updates.firstName !== undefined) body.firstName = updates.firstName;
    if (updates.lastName !== undefined) body.lastName = updates.lastName;

    const response = await authFetch(`${BASE_URL}/auth/me`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || "Failed to update profile");
    }

    Cache.invalidate("currentUser");
    return data;
  },

  // ============================================
  // POSTS
  // ============================================

  // force=true skips the cache — used by the reload button
  getPostStats: async (force = false) => {
    const key = "postStats";
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const response = await authFetch(`${BASE_URL}/posts/stats`);
    if (!response.ok) throw new Error("Failed to fetch post stats");
    const data = await response.json();
    Cache.set(key, data, "postStats");
    return data;
  },

  // Returns { posts, pagination }
  // filter: "all" | "published" | "draft" | "scheduled"
  getPosts: async (
    filter = "published",
    page = 1,
    limit = 10,
    force = false
  ) => {
    const key = `posts:${filter}:${page}:${limit}`;
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const offset = (page - 1) * limit;
    const statusParam = filter && filter !== "all" ? `&status=${filter}` : "";
    const url = `${BASE_URL}/posts?limit=${limit}&offset=${offset}${statusParam}`;

    const response = await authFetch(url);
    if (!response.ok) throw new Error("Failed to fetch posts");

    const data = await response.json();
    const result = {
      posts: data.posts,
      pagination: {
        page,
        totalPages: data.hasMore ? page + 1 : page,
        total: data.posts.length,
      },
    };

    Cache.set(key, result, "posts");
    return result;
  },

  getPostById: async (id, force = false) => {
    const key = `posts:id:${id}`;
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const response = await authFetch(`${BASE_URL}/posts/${id}`);
    if (!response.ok) throw new Error("Failed to fetch post");
    const data = await response.json();
    Cache.set(key, data, "posts");
    return data;
  },

  createPost: async (postData) => {
    const body = {
      categoryId: postData.category || null,
      title: postData.title,
      slug: postData.slug,
      content: postData.content,
      excerpt: postData.excerpt || "",
      featuredImage: postData.featuredImage || "",
      status: postData.status || "draft",
    };

    if (postData.status === "scheduled" && postData.scheduledAt) {
      body.scheduledDate = postData.scheduledAt;
    }

    const response = await authFetch(`${BASE_URL}/posts`, {
      method: "POST",
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to create post");
    }

    const newPost = await response.json();
    AppState.posts.unshift(newPost);

    // New post changes counts and the list — invalidate both
    Cache.invalidateMany("posts", "postStats");
    return newPost;
  },

  updatePost: async (id, postData) => {
    if (postData.scheduledAt) {
      return API.schedulePost(id, postData.scheduledAt);
    }

    const body = {};
    if (postData.categoryId !== undefined)
      body.categoryId = postData.categoryId;
    if (postData.category !== undefined) body.categoryId = postData.category;
    if (postData.title !== undefined) body.title = postData.title;
    if (postData.slug !== undefined) body.slug = postData.slug;
    if (postData.content !== undefined) body.content = postData.content;
    if (postData.excerpt !== undefined) body.excerpt = postData.excerpt;
    if (postData.featuredImage !== undefined)
      body.featuredImage = postData.featuredImage;
    if (postData.status !== undefined) body.status = postData.status;

    const response = await authFetch(`${BASE_URL}/posts/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to update post");
    }

    const updated = await response.json();

    const index = AppState.posts.findIndex((p) => p.id === id);
    if (index !== -1)
      AppState.posts[index] = { ...AppState.posts[index], ...updated };

    // Status may have changed — invalidate list and stats
    Cache.invalidateMany("posts", "postStats");
    return updated;
  },

  publishPost: async (id) => {
    const response = await authFetch(`${BASE_URL}/posts/${id}/publish`, {
      method: "PATCH",
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to publish post");
    }

    const updated = await response.json();

    const index = AppState.posts.findIndex((p) => p.id === id);
    if (index !== -1)
      AppState.posts[index] = { ...AppState.posts[index], ...updated };

    Cache.invalidateMany("posts", "postStats");
    return updated;
  },

  schedulePost: async (id, scheduledDate) => {
    const response = await authFetch(`${BASE_URL}/posts/${id}/schedule`, {
      method: "PATCH",
      body: JSON.stringify({ scheduledDate }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to schedule post");
    }

    Cache.invalidateMany("posts", "postStats");
    return response.json();
  },

  deletePost: async (id) => {
    const response = await authFetch(`${BASE_URL}/posts/${id}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to delete post");
    }

    AppState.posts = AppState.posts.filter((p) => p.id !== id);
    Cache.invalidateMany("posts", "postStats");
    return { success: true };
  },

  // ============================================
  // CATEGORIES
  // ============================================

  getCategories: async (force = false) => {
    const key = "categories";
    if (!force) {
      const cached = Cache.get(key);
      if (cached) {
        AppState.categories = cached;
        return cached;
      }
    }

    const response = await authFetch(`${BASE_URL}/categories`);
    if (!response.ok) throw new Error("Failed to fetch categories");

    const categories = await response.json();
    AppState.categories = categories;
    Cache.set(key, categories, "categories");
    return categories;
  },

  saveCategory: async (categoryData) => {
    if (categoryData.id) {
      const body = {};
      if (categoryData.name) body.name = categoryData.name;
      if (categoryData.slug) body.slug = categoryData.slug;
      if (categoryData.description) body.description = categoryData.description;
      if (categoryData.parent) body.parentId = categoryData.parent;

      const response = await authFetch(
        `${BASE_URL}/categories/${categoryData.id}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update category");
      }

      const updated = await response.json();
      const index = AppState.categories.findIndex(
        (c) => c.id === categoryData.id
      );
      if (index !== -1) AppState.categories[index] = updated;

      // Changing a category also affects post list display
      Cache.invalidateMany("categories", "posts");
      return updated;
    } else {
      const body = { name: categoryData.name };
      if (categoryData.slug) body.slug = categoryData.slug;
      if (categoryData.description) body.description = categoryData.description;
      if (categoryData.parent) body.parentId = categoryData.parent;

      const response = await authFetch(`${BASE_URL}/categories`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to create category");
      }

      const created = await response.json();
      AppState.categories.push(created);
      Cache.invalidate("categories");
      return created;
    }
  },

  deleteCategory: async (id) => {
    const response = await authFetch(`${BASE_URL}/categories/${id}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to delete category");
    }

    AppState.categories = AppState.categories.filter((c) => c.id !== id);
    // Deleting a category un-categorizes posts — invalidate both
    Cache.invalidateMany("categories", "posts");
    return { success: true };
  },

  // ============================================
  // COMMENTS
  // ============================================

  getComments: async (
    filter = "pending",
    page = 1,
    limit = 10,
    force = false
  ) => {
    // Normalise frontend-only filter labels to backend-valid status values
    let backendFilter = filter;
    if (filter === "spam" || filter === "trash") backendFilter = "rejected";
    if (filter === "all") backendFilter = null;

    const key = `comments:${backendFilter ?? "all"}:${page}:${limit}`;
    if (!force) {
      const cached = Cache.get(key);
      if (cached) {
        AppState.comments = cached.comments;
        return cached;
      }
    }

    const offset = (page - 1) * limit;
    const statusParam = backendFilter ? `&status=${backendFilter}` : "";
    const url = `${BASE_URL}/comments?limit=${limit}&offset=${offset}${statusParam}`;

    const response = await authFetch(url);
    if (!response.ok) throw new Error("Failed to fetch comments");

    const data = await response.json();

    const normalised = data.comments.map((c) => ({
      id: c.id,
      author: c.visitor_name || "Staff",
      email: c.visitor_email || "",
      text: c.comment_text,
      postTitle: c.post_title || c.post_id,
      status: c.status,
      createdAt: c.created_at,
    }));

    AppState.comments = normalised;

    const result = {
      comments: normalised,
      pagination: {
        page,
        totalPages: data.hasMore ? page + 1 : page,
        total: normalised.length,
      },
    };

    Cache.set(key, result, "comments");
    return result;
  },

  updateComment: async (id, status) => {
    const mappedStatus = status === "spam" ? "rejected" : status;

    const response = await authFetch(`${BASE_URL}/comments/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: mappedStatus }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to update comment");
    }

    const updated = await response.json();

    const index = AppState.comments.findIndex((c) => c.id === id);
    if (index !== -1) AppState.comments[index].status = mappedStatus;

    // Status changed — all comment filter pages are potentially stale
    Cache.invalidate("comments");
    return updated;
  },

  replyToComment: async (id, commentText) => {
    const response = await authFetch(`${BASE_URL}/comments/${id}/reply`, {
      method: "POST",
      body: JSON.stringify({ commentText }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to post reply");
    }

    // A new reply shows up in the approved list
    Cache.invalidate("comments");
    return response.json();
  },

  deleteComment: async (id) => {
    const response = await authFetch(`${BASE_URL}/comments/${id}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to delete comment");
    }

    AppState.comments = AppState.comments.filter((c) => c.id !== id);
    Cache.invalidate("comments");
    return response.json();
  },

  // ============================================
  // NOTIFICATIONS
  // ============================================

  getNotifications: async (limit = 10, force = false) => {
    const key = `notifications:${limit}`;
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const response = await authFetch(
      `${BASE_URL}/notifications?limit=${limit}`
    );
    if (!response.ok) throw new Error("Failed to fetch notifications");
    const data = await response.json();
    Cache.set(key, data, "notifications");
    return data;
  },

  getUnreadCount: async (force = false) => {
    const key = "notifications:unreadCount";
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const response = await authFetch(`${BASE_URL}/notifications/unread-count`);
    if (!response.ok) return { unreadCount: 0 };
    const data = await response.json();
    Cache.set(key, data, "notifications");
    return data;
  },

  markNotificationRead: async (id) => {
    const response = await authFetch(`${BASE_URL}/notifications/${id}/read`, {
      method: "PATCH",
    });
    if (!response.ok) throw new Error("Failed to mark notification as read");
    Cache.invalidate("notifications");
    return response.json();
  },

  markAllNotificationsRead: async () => {
    const response = await authFetch(`${BASE_URL}/notifications/read-all`, {
      method: "PATCH",
    });
    if (!response.ok)
      throw new Error("Failed to mark all notifications as read");
    Cache.invalidate("notifications");
    return response.json();
  },

  // DELETE /notifications/:id — was missing entirely, needed by the
  // dismiss (×) button added to each notification row in renderNotifications
  deleteNotification: async (id) => {
    const response = await authFetch(`${BASE_URL}/notifications/${id}`, {
      method: "DELETE",
    });
    if (!response.ok) throw new Error("Failed to delete notification");
    Cache.invalidate("notifications");
    return response.json();
  },

  // DELETE /notifications — clear all for logged-in user
  deleteAllNotifications: async () => {
    const response = await authFetch(`${BASE_URL}/notifications`, {
      method: "DELETE",
    });
    if (!response.ok) throw new Error("Failed to clear notifications");
    Cache.invalidate("notifications");
    return response.json();
  },

  // ============================================
  // ANALYTICS
  // ============================================

  getAnalytics: async (period = 30, force = false) => {
    const key = `postStats:analytics:${period}`;
    if (!force) {
      const cached = Cache.get(key);
      if (cached) return cached;
    }

    const response = await authFetch(
      `${BASE_URL}/analytics/overview?period=${encodeURIComponent(period)}`
    );
    if (!response.ok) throw new Error("Failed to fetch analytics");

    const data = await response.json();
    const s = data.summary || {};

    const deviceData = {
      labels: ["Desktop", "Mobile", "Tablet", "Unknown"],
      data: [
        Number(s.desktop || 0),
        Number(s.mobile || 0),
        Number(s.tablet || 0),
        Number(s.unknown || 0),
      ],
    };

    const timeline = Array.isArray(data.timeline) ? data.timeline : [];
    const trafficLabels = timeline.map((row) =>
      new Date(row.day).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    );
    const trafficDataArr = timeline.map((row) => Number(row.views || 0));

    const trafficData = { labels: trafficLabels, data: trafficDataArr };

    const topPosts = (Array.isArray(data.topPosts) ? data.topPosts : []).map(
      (p, i) => ({
        ...p,
        rank: i + 1,
        views: Number(p.view_count || 0),
        uniqueViews: Number(p.unique_view_count || 0),
        avgTime: p.avg_time !== null && p.avg_time !== undefined ? Number(p.avg_time) : null,
        bounceRate:
          p.bounce_rate !== null && p.bounce_rate !== undefined
            ? Number(p.bounce_rate)
            : null,
      })
    );

    const iconFor = (name = "") => {
      const n = name.toLowerCase();
      if (n.includes("google")) return "google";
      if (n.includes("facebook")) return "facebook";
      if (n.includes("twitter") || n.includes("x.com")) return "twitter";
      if (n.includes("linkedin")) return "linkedin";
      if (n.includes("instagram")) return "instagram";
      if (n.includes("youtube")) return "youtube";
      if (n.includes("github")) return "github";
      return "link";
    };

    const referrers = (Array.isArray(data.referrers) ? data.referrers : []).map(
      (r) => ({
        name: r.referrer_name || r.referrer_url || "Direct",
        count: Number(r.visit_count || 0),
        url: r.referrer_url || "",
        icon: iconFor(r.referrer_name || r.referrer_url || ""),
      })
    );

    const finalReferrers =
      referrers.length > 0
        ? referrers
        : [
            { name: "Google", count: 0, icon: "google" },
            { name: "Direct", count: 0, icon: "link" },
            { name: "Twitter", count: 0, icon: "twitter" },
            { name: "LinkedIn", count: 0, icon: "linkedin" },
          ];

    const result = {
      summary: {
        totalViews: Number(s.total_views || 0),
        uniqueViews: Number(s.unique_views || 0),
        avgTime:
          s.avg_session_duration !== null && s.avg_session_duration !== undefined
            ? Number(s.avg_session_duration)
            : null,
        bounceRate:
          s.bounce_rate !== null && s.bounce_rate !== undefined
            ? Number(s.bounce_rate)
            : null,
      },
      trafficData,
      deviceData,
      topPosts,
      referrers: finalReferrers,
    };

    Cache.set(key, result, "postStats");
    return result;
  },

  // ============================================
  // MEDIA  (no backend endpoint yet — kept as mock)
  // ============================================

  getMedia: async (filter = "all", page = 1) => {
    return new Promise((resolve) => {
      setTimeout(() => {
        let filtered = AppState.media;
        if (filter !== "all") {
          filtered = AppState.media.filter((m) => m.type === filter);
        }
        resolve({
          media: filtered,
          pagination: {
            page,
            totalPages: Math.ceil(filtered.length / 20),
            total: filtered.length,
          },
        });
      }, 300);
    });
  },

  uploadMedia: async (file) => {
    return new Promise((resolve) => {
      setTimeout(() => {
        const newMedia = {
          id: Utils.generateId(),
          name: file.name,
          type: file.type.split("/")[0],
          size: Utils.formatFileSize(file.size),
          url: URL.createObjectURL(file),
          uploadedAt: new Date().toISOString(),
        };
        AppState.media.unshift(newMedia);
        resolve(newMedia);
      }, 1000);
    });
  },

  // ============================================
  // USERS
  // ============================================

  getUsers: async (filter = "all", page = 1, limit = 20, force = false) => {
    const key = `users:${filter}:${page}:${limit}`;
    if (!force) {
      const cached = Cache.get(key);
      if (cached) {
        AppState.users = cached.users;
        return cached;
      }
    }

    const offset = (page - 1) * limit;
    const params = new URLSearchParams({ limit, offset });

    const roleFilters = ["admin", "editor", "author"];
    const statusFilters = ["active", "suspended", "pending"];

    if (filter !== "all") {
      if (roleFilters.includes(filter)) {
        params.append("role", filter);
      } else if (statusFilters.includes(filter)) {
        params.append("status", filter);
      }
    }

    const response = await authFetch(`${BASE_URL}/users?${params.toString()}`);
    if (!response.ok) throw new Error("Failed to fetch users");

    const data = await response.json();
    AppState.users = data.users;

    const result = {
      users: data.users,
      pagination: {
        page,
        totalPages: data.hasMore ? page + 1 : page,
        total: data.users.length,
      },
    };

    Cache.set(key, result, "users");
    return result;
  },

  updateUser: async (id, updates) => {
    const response = await authFetch(`${BASE_URL}/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to update user");
    }

    const updated = await response.json();

    const index = AppState.users.findIndex((u) => u.id === id);
    if (index !== -1)
      AppState.users[index] = { ...AppState.users[index], ...updated };

    Cache.invalidate("users");
    return updated;
  },

  deleteUser: async (id) => {
    const response = await authFetch(`${BASE_URL}/users/${id}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to delete user");
    }

    AppState.users = AppState.users.filter((u) => u.id !== id);
    Cache.invalidate("users");
    return { success: true };
  },

  // Invites a new user via POST /users/invite (admin-only, emails setup link).
  inviteUser: async (email, role) => {
    const response = await authFetch(`${BASE_URL}/users/invite`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to invite user");
    }

    // New user should appear in the list on next load
    Cache.invalidate("users");
    return response.json();
  },
};
