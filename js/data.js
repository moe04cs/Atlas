// ==========================================================================
// File: js/data.js
// Arabic Slang Atlas - Asynchronous Data Access Layer
// ==========================================================================

const API_BASE_URL = "https://arabic-atlas.onrender.com/api";

/**
 * Fetches all active dialects (MACRO -> REGIONAL -> LOCAL) with coordinates.
 * Target Endpoint: GET /api/dialects
 */
async function fetchDialects() {
    try {
        const response = await fetch(`${API_BASE_URL}/dialects`);
        if (!response.ok) {
            throw new Error(`HTTP error fetching dialects: status ${response.status}`);
        }
        return await response.json();
    } catch (error) {
        console.error("Failed to load dialects from API:", error);
        return [];
    }
}

/**
 * Fetches slang entries using PostgreSQL pg_trgm fuzzy search and hierarchy roll-up.
 * Target Endpoint: GET /api/entries?q={query}&dialect={dialectCode}&status=ALL&limit={limit}
 */
async function fetchEntries(query = "", dialectCode = "ALL", limit = 100) {
    try {
        const params = new URLSearchParams();
        params.append("limit", limit); // Removed status=ALL -> defaults to APPROVED only

        if (query && query.trim() !== "") {
            params.append("q", query.trim());
        }

        if (dialectCode && dialectCode !== "ALL") {
            params.append("dialect", dialectCode);
        }

        const response = await fetch(`${API_BASE_URL}/entries?${params.toString()}`);
        if (!response.ok) {
            throw new Error(`HTTP error fetching entries: status ${response.status}`);
        }
        return await response.json();
    } catch (error) {
        console.error("Failed to load entries from API:", error);
        return [];
    }
}

/**
 * Submits a new community slang entry.
 * Target Endpoint: POST /api/entries
 */
async function createEntry(payload) {
    const response = await fetch(`${API_BASE_URL}/entries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || `HTTP error creating entry: status ${response.status}`);
    }

    return await response.json();
}