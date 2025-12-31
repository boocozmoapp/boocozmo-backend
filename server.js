const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const knex = require("knex");
const cors = require("cors");
const bcrypt = require("bcrypt");
const geolib = require("geolib");

const app = express();

// Enable CORS for all REST endpoints
app.use(cors({ origin: "*" })); // allow all origins for now
app.use(express.json()); // parse JSON bodies

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*", // allow all origins for Socket.IO
    methods: ["GET", "POST"],
  },
});


const PORT = 3000;

app.use(express.json({ limit: "5mb" }));
app.use(cors());

// -------------------- INIT DB --------------------

const db = knex({
  client: "sqlite3",
  connection: {
    filename: "./dev.sqlite3",
  },
  useNullAsDefault: true,
});

// -------------------- TABLES / MIGRATIONS --------------------


// Add this route after the existing /login route
app.post("/validate-session", async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ error: "Email is required." });
  }

  try {
    // Check if the user exists in the database
    const user = await db("users").where({ email }).first();

    if (!user) {
      return res.status(401).json({ valid: false, error: "User not found." });
    }

    // If the user exists in the database, consider the session valid
    // This approach assumes that as long as the user account exists,
    // the stored user data in the frontend is valid
    res.status(200).json({ valid: true });
  } catch (err) {
    console.error("Error validating session:", err);
    res.status(500).json({ error: "Failed to validate session." });
  }
});

// Users table
db.schema.hasTable("users").then((exists) => {
  if (!exists) {
    return db.schema
      .createTable("users", (table) => {
        table.increments("id").primary();
        table.string("name").notNullable();
        table.string("email").notNullable().unique();
        table.string("password").notNullable();
        table.timestamp("created_at").defaultTo(db.fn.now());
      })
      .then(() => console.log("✅ Users table created."));
  }
});

// Offers table
db.schema.hasTable("offers").then(async (exists) => {
  if (!exists) {
    await db.schema.createTable("offers", (table) => {
      table.increments("id").primary();
      table.string("type");
      table.string("bookTitle").notNullable();
      table.string("exchangeBook").nullable();
      table.integer("price").nullable();
      table.float("latitude").nullable();
      table.float("longitude").nullable();
      table.string("imageUrl").nullable();
      table.string("condition").nullable();
      table.string("ownerEmail").notNullable();
      table.string("state").notNullable().defaultTo("open");
      table.timestamp("created_at").defaultTo(db.fn.now());
    });
    console.log("✅ Offers table created with state column.");
  } else {
    const hasStateColumn = await db.schema.hasColumn("offers", "state");
    if (!hasStateColumn) {
      await db.schema.alterTable("offers", (table) => {
        table.string("state").notNullable().defaultTo("open");
      });
      console.log("✅ Added 'state' column to offers table.");
    }
  }
});

// Stores table
db.schema.hasTable("stores").then((exists) => {
  if (!exists) {
    return db.schema
      .createTable("stores", (table) => {
        table.increments("id").primary();
        table.string("name").notNullable();
        table.string("ownerEmail").notNullable();
        table.timestamp("created_at").defaultTo(db.fn.now());
      })
      .then(() => console.log("✅ Stores table created."));
  }
});

// Store_Offers table
db.schema.hasTable("store_offers").then((exists) => {
  if (!exists) {
    return db.schema
      .createTable("store_offers", (table) => {
        table.increments("id").primary();
        table.integer("store_id").notNullable();
        table.integer("offer_id").notNullable();
        table.timestamp("created_at").defaultTo(db.fn.now());
        table.unique(["store_id", "offer_id"]);
      })
      .then(() => console.log("✅ Store_Offers table created."));
  }
});

// Chats table
db.schema.hasTable("chats").then(async (exists) => {
  if (!exists) {
    await db.schema.createTable("chats", (table) => {
      table.increments("id").primary();
      table.string("user1").notNullable();
      table.string("user2").notNullable();
      table.integer("offer_id").notNullable();
      table.string("title").nullable();
      table.timestamp("created_at").defaultTo(db.fn.now());
      table.timestamp("last_message_at").nullable();
      table.boolean("unread_user1").notNullable().defaultTo(false);
      table.boolean("unread_user2").notNullable().defaultTo(false);
    });
    console.log("✅ Chats table created.");
  } else {
    const hasUnreadFields = await Promise.all([
      db.schema.hasColumn("chats", "unread_user1"),
      db.schema.hasColumn("chats", "unread_user2"),
    ]);
    if (!hasUnreadFields[0] || !hasUnreadFields[1]) {
      await db.schema.alterTable("chats", (table) => {
        table.boolean("unread_user1").notNullable().defaultTo(false);
        table.boolean("unread_user2").notNullable().defaultTo(false);
      });
      console.log("✅ Added unread_user1 and unread_user2 to chats table.");
    }
  }
});

// Messages table
db.schema.hasTable("messages").then(async (exists) => {
  if (!exists) {
    await db.schema.createTable("messages", (table) => {
      table.increments("id").primary();
      table.integer("chat_id").notNullable();
      table.string("senderEmail").notNullable();
      table.string("receiverEmail").notNullable();
      table.text("content").notNullable();
      table.integer("offer_id").nullable();
      table.timestamp("created_at").defaultTo(db.fn.now());
      table.boolean("is_read").notNullable().defaultTo(false);
    });
    console.log("✅ Messages table created with is_read.");
  } else {
    const hasChatId = await db.schema.hasColumn("messages", "chat_id");
    if (!hasChatId) {
      await db.schema.alterTable("messages", (table) => {
        table.integer("chat_id").notNullable().defaultTo(0);
      });
      console.log("✅ Added chat_id to messages table.");
    }
    const hasOfferId = await db.schema.hasColumn("messages", "offer_id");
    if (!hasOfferId) {
      await db.schema.alterTable("messages", (table) => {
        table.integer("offer_id").nullable();
      });
      console.log("✅ Added offer_id to messages table.");
    }
    const hasIsRead = await db.schema.hasColumn("messages", "is_read");
    if (!hasIsRead) {
      await db.schema.alterTable("messages", (table) => {
        table.boolean("is_read").notNullable().defaultTo(false);
      });
      console.log("✅ Added is_read to messages table.");
    }
  }
});

// Push Tokens table (retained for potential future use)
db.schema.hasTable("push_tokens").then(async (exists) => {
  if (!exists) {
    await db.schema
      .createTable("push_tokens", (table) => {
        table.increments("id").primary();
        table.string("email").notNullable();
        table.string("token").notNullable();
        table.float("latitude").nullable();
        table.float("longitude").nullable();
        table.timestamp("created_at").defaultTo(db.fn.now());
        table.unique(["email", "token"]);
      })
      .then(() => console.log("✅ Push Tokens table created with location."));
  } else {
    const hasLocation = await Promise.all([
      db.schema.hasColumn("push_tokens", "latitude"),
      db.schema.hasColumn("push_tokens", "longitude"),
    ]);
    if (!hasLocation[0] || !hasLocation[1]) {
      await db.schema.alterTable("push_tokens", (table) => {
        table.float("latitude").nullable();
        table.float("longitude").nullable();
      });
      console.log("✅ Added latitude and longitude to push_tokens table.");
    }
  }
});

// Saved offers table
db.schema.hasTable("saved_offers").then((exists) => {
  if (!exists) {
    return db.schema
      .createTable("saved_offers", (table) => {
        table.increments("id").primary();
        table.integer("offer_id").notNullable();
        table.string("saved_by").notNullable();
        table.timestamp("created_at").defaultTo(db.fn.now());
        table.unique(["offer_id", "saved_by"]);
      })
      .then(() => console.log("✅ Saved Offers table created."));
  }
});

// -------------------- ROUTES --------------------

// Health
app.get("/", (req, res) => {
  res.send("📦 Ailchi backend working!");
});

// -------------------- USER AUTH --------------------

app.post("/signup", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: "All fields required." });

  try {
    const existing = await db("users").where({ email }).first();
    if (existing)
      return res.status(409).json({ error: "Email already in use." });

    const hash = await bcrypt.hash(password, 10);
    const [id] = await db("users").insert({ name, email, password: hash });
    res.status(201).json({ id, name, email });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Signup failed." });
  }
});

app.post("/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: "Email and password required." });

  try {
    const user = await db("users").where({ email }).first();
    if (!user || !(await bcrypt.compare(password, user.password)))
      return res.status(401).json({ error: "Invalid credentials." });
    res.status(200).json({ id: user.id, name: user.name, email: user.email });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Login failed." });
  }
});

// -------------------- OFFERS --------------------

app.post("/submit-offer", async (req, res) => {
  const {
    type,
    bookTitle,
    exchangeBook,
    price,
    latitude,
    longitude,
    image,
    condition,
    ownerEmail,
  } = req.body;

  if (!ownerEmail)
    return res.status(401).json({ error: "Not logged in." });
  if (!type || !["buy", "sell", "exchange"].includes(type))
    return res.status(400).json({ error: "Invalid or missing offer type." });
  if (!bookTitle || bookTitle.trim() === "")
    return res.status(400).json({ error: "Book title is required." });
  if (
    (type === "buy" || type === "sell") &&
    (price === undefined || isNaN(price))
  )
    return res.status(400).json({ error: "Valid price required." });
  if (type === "exchange" && (!exchangeBook || exchangeBook.trim() === ""))
    return res.status(400).json({ error: "Exchange book required." });

  try {
    const newOffer = {
      type,
      bookTitle,
      exchangeBook: type === "exchange" ? exchangeBook : null,
      price: type === "buy" || type === "sell" ? price : null,
      latitude,
      longitude,
      imageUrl: image,
      condition,
      ownerEmail,
      state: "open",
    };

    const [id] = await db("offers").insert(newOffer);
    res.status(201).json({ id, ...newOffer });
  } catch (err) {
    console.error("Failed to create offer:", err);
    res.status(500).json({ error: "Failed to create offer." });
  }
});

app.get("/offers", async (req, res) => {
  try {
    const offers = await db("offers")
      .where({ state: "open" })
      .orderBy("created_at", "desc");
    res.status(200).json(offers);
  } catch (err) {
    console.error("Failed to fetch offers:", err);
    res.status(500).json({ error: "Failed to fetch offers." });
  }
});

app.post("/close-deal", async (req, res) => {
  const { offer_id } = req.body;
  if (!offer_id)
    return res.status(400).json({ error: "offer_id is required." });

  try {
    const offer = await db("offers").where({ id: offer_id }).first();
    if (!offer) return res.status(404).json({ error: "Offer not found." });
    if (offer.state === "closed")
      return res.status(400).json({ error: "Offer is already closed." });

    await db("offers").where({ id: offer_id }).update({ state: "closed" });
    res.status(200).json({ message: "Offer closed successfully." });
  } catch (err) {
    console.error("Failed to close deal:", err);
    res.status(500).json({ error: "Failed to close deal." });
  }
});

app.get("/search-offers", async (req, res) => {
  const { query = "", price = "all" } = req.query;
  try {
    let baseQuery = db("offers")
      .whereRaw("LOWER(bookTitle) LIKE ?", [`%${query.toLowerCase()}%`])
      .andWhere({ state: "open" });

    if (price !== "all") {
      if (price === "low") baseQuery = baseQuery.andWhere("price", "<=", 500);
      else if (price === "medium")
        baseQuery = baseQuery
          .andWhere("price", ">", 500)
          .andWhere("price", "<=", 1000);
      else if (price === "high")
        baseQuery = baseQuery.andWhere("price", ">", 1000);
    }

    const results = await baseQuery.orderBy("created_at", "desc");
    res.json(results);
  } catch (err) {
    console.error("Error fetching filtered offers:", err);
    res.status(500).json({ error: "Failed to search offers." });
  }
});

app.post("/save-offer", async (req, res) => {
  const { offer_id, saved_by } = req.body;
  if (!offer_id || !saved_by)
    return res.status(400).json({ error: "offer_id and saved_by required." });

  try {
    const offer = await db("offers").where({ id: offer_id }).first();
    if (!offer) return res.status(404).json({ error: "Offer not found." });

    const alreadySaved = await db("saved_offers")
      .where({ offer_id, saved_by })
      .first();
    if (alreadySaved)
      return res.status(200).json({ message: "Already saved." });

    await db("saved_offers").insert({ offer_id, saved_by });
    res.status(201).json({ message: "Offer saved." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to save offer." });
  }
});

app.post("/unsave-offer", async (req, res) => {
  const { offer_id, saved_by } = req.body;
  if (!offer_id || !saved_by)
    return res.status(400).json({ error: "offer_id and saved_by required." });

  try {
    const offer = await db("offers").where({ id: offer_id }).first();
    if (!offer) return res.status(404).json({ error: "Offer not found." });

    const savedOffer = await db("saved_offers")
      .where({ offer_id, saved_by })
      .first();
    if (!savedOffer)
      return res.status(404).json({ error: "Offer not saved by this user." });

    await db("saved_offers").where({ offer_id, saved_by }).del();
    res.status(200).json({ message: "Offer unsaved." });
  } catch (err) {
    console.error("Failed to unsave offer:", err);
    res.status(500).json({ error: "Failed to unsave offer." });
  }
});

app.get("/saved-offers", async (req, res) => {
  const { email } = req.query;
  if (!email)
    return res.status(400).json({ error: "Missing email." });

  try {
    const saved = await db("saved_offers").where({ saved_by: email });
    const offerIds = saved.map((s) => s.offer_id);
    if (offerIds.length === 0) return res.status(200).json([]);
    const offers = await db("offers").whereIn("id", offerIds);
    res.status(200).json(offers);
  } catch (err) {
    console.error("Error fetching saved offers:", err);
    res.status(500).json({ error: "Failed to fetch saved offers." });
  }
});

// PATCH /offers/:id
app.patch("/offers/:id", async (req, res) => {
  const { id } = req.params;
  const { bookTitle, price, condition, email } = req.body;

  if (!email) return res.status(400).json({ error: "Email required" });

  try {
    // 1. Check ownership
    const offer = await db("offers").where({ id }).first();
    if (!offer) return res.status(404).json({ error: "Offer not found" });
    if (offer.ownerEmail !== email) {
      return res.status(403).json({ error: "Not authorized" });
    }

    // 2. Update
    const updated = {
      bookTitle: bookTitle ?? offer.bookTitle,
      price: price !== undefined ? price : offer.price,
      condition: condition ?? offer.condition,
    };

    await db("offers").where({ id }).update(updated);

    // 3. Return fresh data
    const newOffer = await db("offers").where({ id }).first();
    res.status(200).json(newOffer);
  } catch (err) {
    console.error("Update failed:", err);
    res.status(500).json({ error: "Failed to update offer" });
  }
});

// DELETE /my-offers/:id
app.delete("/my-offers/:id", async (req, res) => {
  const { id } = req.params;
  const { email } = req.body;

  if (!email) return res.status(400).json({ error: "Email required" });

  try {
    const offer = await db("offers").where({ id }).first();
    if (!offer) return res.status(404).json({ error: "Offer not found" });
    if (offer.ownerEmail !== email) {
      return res.status(403).json({ error: "Not authorized" });
    }

    await db("offers").where({ id }).del();
    res.status(200).json({ success: true });
  } catch (err) {
    console.error("Delete failed:", err);
    res.status(500).json({ error: "Failed to delete offer" });
  }
});
// -------------------- STORES --------------------

app.post("/create-store", async (req, res) => {
  const { name, ownerEmail, offers } = req.body;

  if (!name || !ownerEmail || !Array.isArray(offers) || offers.length === 0) {
    return res.status(400).json({ error: "Invalid input." });
  }

  try {
    const user = await db("users").where({ email: ownerEmail }).first();
    if (!user) return res.status(404).json({ error: "User not found." });

    await db.transaction(async (trx) => {
      const [storeId] = await trx("stores").insert({ name, ownerEmail });

      const storeOffers = [];
      for (const offer of offers) {
        const {
          type,
          bookTitle,
          exchangeBook,
          price,
          latitude,
          longitude,
          image,
          condition,
        } = offer;

        if (!type || !["buy", "sell", "exchange"].includes(type)) {
          throw new Error("Invalid offer type.");
        }
        if (!bookTitle || bookTitle.trim() === "") {
          throw new Error("Book title required.");
        }
        if (
          (type === "buy" || type === "sell") &&
          (price === undefined || isNaN(price))
        ) {
          throw new Error("Valid price required.");
        }
        if (
          type === "exchange" &&
          (!exchangeBook || exchangeBook.trim() === "")
        ) {
          throw new Error("Exchange book required.");
        }

        const newOffer = {
          type,
          bookTitle,
          exchangeBook: type === "exchange" ? exchangeBook : null,
          price: type === "buy" || type === "sell" ? price : null,
          latitude,
          longitude,
          imageUrl: image,
          condition,
          ownerEmail,
          state: "open",
        };

        const [offerId] = await trx("offers").insert(newOffer);
        storeOffers.push({ store_id: storeId, offer_id: offerId });
      }

      await trx("store_offers").insert(storeOffers);

      const store = await trx("stores").where({ id: storeId }).first();
      const offerIds = await trx("store_offers")
        .where({ store_id: storeId })
        .select("offer_id");
      const offersData = await trx("offers").whereIn(
        "id",
        offerIds.map((o) => o.offer_id)
      );

      res
        .status(201)
        .json({ store: { id: storeId, name, ownerEmail }, offers: offersData });
    });
  } catch (err) {
    console.error("Failed to create store:", err);
    res.status(500).json({ error: `Failed to create store: ${err.message}` });
  }
});

app.get("/stores", async (req, res) => {
  const { includeOffers = "false" } = req.query;

  try {
    const stores = await db("stores").select("*").orderBy("created_at", "desc");
    const result = [];

    for (const store of stores) {
      const offerIds = await db("store_offers")
        .where({ store_id: store.id })
        .select("offer_id");
      const storeData = {
        id: store.id,
        name: store.name,
        ownerEmail: store.ownerEmail,
        created_at: store.created_at,
        offerIds: offerIds.map((o) => o.offer_id),
      };

      if (includeOffers === "true") {
        const offers = await db("offers")
          .whereIn(
            "id",
            offerIds.map((o) => o.offer_id)
          )
          .where({ state: "open" });
        storeData.offers = offers;
      }

      result.push(storeData);
    }

    res.status(200).json(result);
  } catch (err) {
    console.error("Failed to fetch stores:", err);
    res.status(500).json({ error: "Failed to fetch stores." });
  }
});

app.delete("/delete-store/:id", async (req, res) => {
  const { id } = req.params;
  const { ownerEmail } = req.query;

  try {
    const store = await db("stores").where({ id }).first();
    if (!store) return res.status(404).json({ error: "Store not found." });
    if (ownerEmail && store.ownerEmail !== ownerEmail) {
      return res.status(403).json({ error: "Not authorized." });
    }

    await db.transaction(async (trx) => {
      await trx("store_offers").where({ store_id: id }).del();
      await trx("stores").where({ id }).del();
    });

    res.status(200).json({ message: "Store deleted successfully." });
  } catch (err) {
    console.error("Failed to delete store:", err);
    res.status(500).json({ error: "Failed to delete store." });
  }
});

app.post("/store-offers", async (req, res) => {
  const { store } = req.body;

  if (!store || !Array.isArray(store.offerIds) || store.offerIds.length === 0) {
    return res.status(400).json({ error: "Invalid input." });
  }

  try {
    const offers = await db("offers")
      .whereIn("id", store.offerIds)
      .where({ state: "open" })
      .orderBy("created_at", "desc");

    if (offers.length === 0) {
      return res.status(404).json({ error: "No open offers found." });
    }

    res.status(200).json(offers);
  } catch (err) {
    console.error("Failed to fetch store offers:", err);
    res.status(500).json({ error: "Failed to fetch store offers." });
  }
});

// -------------------- CHAT & MESSAGES --------------------

function normalizePair(u1, u2) {
  return [u1, u2].sort();
}

app.post("/create-chat", async (req, res) => {
  const { user1, user2, offer_id, title } = req.body;
  if (!user1 || !user2 || !offer_id || user1 === user2) {
    return res.status(400).json({ error: "Invalid input." });
  }

  try {
    const [a, b] = normalizePair(user1, user2);

    const [chatId] = await db("chats").insert({
      user1: a,
      user2: b,
      offer_id,
      title: title || null,
      last_message_at: null,
      created_at: new Date(),
    });

    const chat = await db("chats").where({ id: chatId }).first();
    res.status(201).json(chat);
  } catch (err) {
    console.error("Failed to create chat:", err);
    res.status(500).json({ error: "Could not create chat." });
  }
});

app.get("/find-chats", async (req, res) => {
  const { user1, user2, offer_id } = req.query;
  if (!user1 || !user2 || !offer_id)
    return res.status(400).json({ error: "Invalid input." });

  try {
    const [a, b] = normalizePair(user1, user2);
    const chats = await db("chats")
      .where({ user1: a, user2: b, offer_id })
      .orderBy("created_at", "desc");
    res.status(200).json(chats);
  } catch (err) {
    console.error("Failed to find chats:", err);
    res.status(500).json({ error: "Could not find chats." });
  }
});

app.get("/chats", async (req, res) => {
  const { user } = req.query;
  if (!user)
    return res.status(400).json({ error: "Missing user query param." });

  try {
    const chats = await db("chats")
      .select(
        "chats.*",
        "offers.bookTitle as offer_title",
        db.raw(
          "CASE WHEN chats.user1 = ? THEN users2.name ELSE users1.name END as other_user_name",
          [user]
        )
      )
      .leftJoin("offers", "chats.offer_id", "offers.id")
      .leftJoin("users as users1", "chats.user1", "users1.email")
      .leftJoin("users as users2", "chats.user2", "users2.email")
      .where("chats.user1", user)
      .orWhere("chats.user2", user)
      .orderBy("chats.last_message_at", "desc")
      .orderBy("chats.created_at", "desc");

    res.status(200).json(chats);
  } catch (err) {
    console.error("Failed to fetch chats:", err);
    res.status(500).json({ error: "Failed to fetch chats." });
  }
});

app.get("/chats/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const chat = await db("chats").where({ id }).first();
    if (!chat) return res.status(404).json({ error: "Chat not found." });

    const messages = await db("messages")
      .where({ chat_id: id })
      .orderBy("created_at", "asc");
    res.status(200).json({ chat, messages });
  } catch (err) {
    console.error("Failed to fetch chat:", err);
    res.status(500).json({ error: "Failed to fetch chat." });
  }
});

app.post("/send-message", async (req, res) => {
  const { sender, receiver, content, offer_id, chat_id, useExistingChat } =
    req.body;

  if (!sender || !receiver || !content) {
    return res.status(400).json({ error: "Invalid input." });
  }

  if (!chat_id && !offer_id && !useExistingChat) {
    return res.status(400).json({ error: "Provide chat_id or offer_id." });
  }

  try {
    let targetChatId = chat_id;

    if (!targetChatId) {
      const [a, b] = normalizePair(sender, receiver);

      if (useExistingChat) {
        const existing = await db("chats")
          .where({ user1: a, user2: b, offer_id })
          .orderBy("last_message_at", "desc")
          .orderBy("created_at", "desc")
          .first();

        if (existing) {
          targetChatId = existing.id;
        }
      }

      if (!targetChatId) {
        const offer = await db("offers").where({ id: offer_id }).first();
        const title = offer ? `Chat about ${offer.bookTitle}` : "New Chat";
        const [newChatId] = await db("chats").insert({
          user1: a,
          user2: b,
          offer_id,
          title,
          created_at: new Date(),
          last_message_at: new Date(),
        });
        targetChatId = newChatId;
      }
    }

    const [msgId] = await db("messages").insert({
      chat_id: targetChatId,
      senderEmail: sender,
      receiverEmail: receiver,
      content,
      offer_id: offer_id || null,
      created_at: new Date(),
      is_read: false,
    });

    await db("chats")
      .where({ id: targetChatId })
      .update({ last_message_at: new Date() });

    const message = await db("messages").where({ id: msgId }).first();

    io.to(`chat_${targetChatId}`).emit("new_message", message);

    res.status(201).json({ message });
  } catch (err) {
    console.error("Failed to send message:", err);
    res.status(500).json({ error: "Could not send message." });
  }
});

app.get("/chat-messages", async (req, res) => {
  const { chat_id, limit = 50, offset = 0 } = req.query;
  if (!chat_id) return res.status(400).json({ error: "chat_id required" });

  try {
    const messages = await db("messages")
      .where({ chat_id })
      .orderBy("created_at", "asc")
      .limit(limit)
      .offset(offset);

    const total = await db("messages")
      .where({ chat_id })
      .count("* as count")
      .first();

    res.status(200).json({ messages, total: total.count });
  } catch (err) {
    console.error("Failed to fetch messages:", err);
    res.status(500).json({ error: "Could not fetch messages." });
  }
});

app.get("/user-messages", async (req, res) => {
  const { user } = req.query;
  if (!user)
    return res.status(400).json({ error: "Missing user query param." });

  try {
    const messages = await db("messages")
      .where("senderEmail", user)
      .orWhere("receiverEmail", user)
      .orderBy("created_at", "desc");
    res.status(200).json(messages);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch user messages." });
  }
});

app.get("/unread-messages", async (req, res) => {
  const { email } = req.query;
  if (!email)
    return res.status(400).json({ error: "Missing email query param." });

  try {
    const count = await db("messages")
      .where({ receiverEmail: email, is_read: false })
      .count("* as count")
      .first();
    res.status(200).json({ unreadCount: count.count });
  } catch (err) {
    console.error("Failed to fetch unread messages:", err);
    res.status(500).json({ error: "Failed to fetch unread messages." });
  }
});

app.post("/mark-read", async (req, res) => {
  const { chat_id, user } = req.body;
  if (!chat_id || !user)
    return res.status(400).json({ error: "chat_id and user required." });

  try {
    await db("messages")
      .where({ chat_id, receiverEmail: user, is_read: false })
      .update({ is_read: true });
    res.status(200).json({ message: "Messages marked as read." });
  } catch (err) {
    console.error("Failed to mark messages as read:", err);
    res.status(500).json({ error: "Failed to mark messages as read." });
  }
});

app.post("/register-push-token", async (req, res) => {
  const { email, token } = req.body;
  if (!email || !token)
    return res.status(400).json({ error: "email and token required." });

  try {
    const existing = await db("push_tokens")
      .where({ email, token })
      .first();
    if (!existing) {
      await db("push_tokens").insert({ email, token });
    }
    console.log(`Registered push token for ${email}: ${token}`);
    res.status(200).json({ message: "Push token registered." });
  } catch (err) {
    console.error("Failed to register push token:", err);
    res.status(500).json({ error: "Failed to register push token." });
  }
});

// -------------------- MISC --------------------

app.get("/my-offers", async (req, res) => {
  const { email } = req.query;
  if (!email)
    return res.status(400).json({ error: "Missing email query param." });

  try {
    const myOffers = await db("offers")
      .where({ ownerEmail: email })
      .orderBy("created_at", "desc");
    res.status(200).json(myOffers);
  } catch (err) {
    console.error("Failed to fetch user's offers:", err);
    res.status(500).json({ error: "Failed to fetch user's offers." });
  }
});

app.post("/get-usernames", async (req, res) => {
  const { emails } = req.body;
  if (!Array.isArray(emails) || emails.length === 0)
    return res.status(400).json({ error: "Invalid input." });

  try {
    const users = await db("users")
      .whereIn("email", emails)
      .select("email", "name");
    const map = {};
    users.forEach((user) => {
      map[user.email] = user.name;
    });
    res.status(200).json(map);
  } catch (err) {
    console.error("Error fetching usernames:", err);
    res.status(500).json({ error: "Failed to fetch usernames." });
  }
});

// -------------------- SOCKET.IO --------------------

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join_chat", (chat_id) => {
    socket.join(`chat_${chat_id}`);
    console.log(`User ${socket.id} joined chat_${chat_id}`);
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});

// -------------------- SERVER START --------------------

server.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server running at http://0.0.0.0:${PORT}`);
});