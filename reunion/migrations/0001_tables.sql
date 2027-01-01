-- Everything on the site lives here, so it can be changed without a deploy. See "Changing things" in the README.

CREATE TABLE families (
  name     TEXT PRIMARY KEY,
  position INTEGER NOT NULL DEFAULT 0
);

-- Who may use the site. An admin can also belong to a family, or to none.
CREATE TABLE members (
  email    TEXT PRIMARY KEY COLLATE NOCASE CHECK (email = trim(email)),
  family   TEXT REFERENCES families (name) ON UPDATE CASCADE ON DELETE CASCADE,
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  CHECK (family IS NOT NULL OR is_admin = 1)
);

CREATE TABLE options (
  id       TEXT PRIMARY KEY,  -- also the picture, public/scenes/<id>.svg. Without one a general picture is shown.
  position INTEGER NOT NULL DEFAULT 0,
  active   INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),  -- 0 takes the place off the site
  name     TEXT NOT NULL,
  stay     TEXT NOT NULL,
  fly_into TEXT NOT NULL,
  drive    TEXT NOT NULL,
  weather  TEXT,
  kids     TEXT NOT NULL CHECK (json_type(kids) = 'array'),    -- '["Pool", "Farm animals"]'
  adults   TEXT NOT NULL CHECK (json_type(adults) = 'array'),
  note     TEXT
);

-- Example houses for each place, with the price quoted for one stay.
CREATE TABLE listings (
  url        TEXT PRIMARY KEY CHECK (url GLOB 'https://www.airbnb.com/rooms/*' OR url GLOB 'https://www.vrbo.com/*'),
  option_id  TEXT NOT NULL REFERENCES options (id) ON UPDATE CASCADE ON DELETE CASCADE,
  name       TEXT NOT NULL,
  bedrooms   INTEGER NOT NULL,
  rating     TEXT,
  price      INTEGER NOT NULL CHECK (price > 0),  -- US dollars for the whole stay, with fees
  price_from TEXT NOT NULL CHECK (price_from IS date(price_from)),
  price_to   TEXT NOT NULL CHECK (price_to IS date(price_to)),
  checked_on TEXT NOT NULL CHECK (checked_on IS date(checked_on)),
  CHECK (price_from < price_to)
);

CREATE TABLE requirements (
  id       INTEGER PRIMARY KEY,
  position INTEGER NOT NULL DEFAULT 0,
  text     TEXT NOT NULL
);

-- One row per family. The primary key is what enforces "one vote per family".
CREATE TABLE votes (
  family       TEXT PRIMARY KEY REFERENCES families (name) ON UPDATE CASCADE ON DELETE CASCADE,
  ranking      TEXT NOT NULL CHECK (json_type(ranking) = 'array'),  -- option ids, first choice first
  submitted_by TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- What each family shares with everyone. Unlike votes, this can be edited at any time.
CREATE TABLE family_info (
  family     TEXT PRIMARY KEY REFERENCES families (name) ON UPDATE CASCADE ON DELETE CASCADE,
  dates      TEXT NOT NULL DEFAULT '[]' CHECK (json_type(dates) = 'array'),  -- [{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }]
  notes      TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
