-- The content the site starts with. This runs once, so later deploys never overwrite changes made in the database.
-- Emails are not here because this repo is public. See members.example.sql.

INSERT INTO families (name, position) VALUES ('Olszewski', 1), ('Clements', 2), ('Cook', 3), ('Mayers', 4);

INSERT INTO requirements (position, text) VALUES
  (1, 'Room for at least 16 in one rental, with at least five bedrooms'),
  (2, '$10,000 or less for the week, before taxes'),
  (3, 'Open for a full week in summer 2027'),
  (4, 'Listed on Airbnb or Vrbo'),
  (5, 'Plenty to do for both kids and adults'),
  (6, 'Within about two and a half hours of a major airport');

INSERT INTO options (id, position, name, stay, fly_into, drive, weather, kids, adults, note) VALUES
  ('hill-country', 1, 'Texas Hill Country', 'Ranch house near Fredericksburg, Texas',
   'Austin or San Antonio', 'About 1.5 hours', 'Hot, in the 90s',
   '["Farm animals", "Pool", "River swimming holes", "Peach picking"]',
   '["Wineries", "Porch time", "Stargazing"]',
   'Houston can drive it in about 4 hours.'),
  ('grand-lake', 2, 'Grand Lake', 'Mountain house in Colorado, on the quieter side of Rocky Mountain National Park',
   'Denver', 'About 2 to 2.5 hours', 'In the 70s',
   '["Moose and elk spotting", "Easy hikes", "Lake days", "Horseback rides"]',
   '["Rocky Mountain National Park", "Boating", "Hot tub and fire pit nights"]',
   'Direct flights from all our cities.'),
  ('lake-hartwell', 3, 'Lake Hartwell', 'Lake house on the Georgia and South Carolina line',
   'Greenville, SC or Atlanta', 'About 1 hour from Greenville, 2 hours from Atlanta', NULL,
   '["Dock swimming", "Kayaks", "Boat days"]',
   '["Pontoon rental", "Fishing", "Lazy lake days"]',
   'Nashville can drive it in about 5 hours. Longest trip for the West Coast.'),
  ('mt-hood', 4, 'Mt. Hood', 'Mountain house in Oregon',
   'Portland', 'About 1 to 1.5 hours', 'In the 70s',
   '["Easy forest hikes", "Creek and lake play", "Hood River berry picking, about an hour away"]',
   '["Mt. Hood views", "Columbia Gorge day trip", "Breweries"]',
   'Longest trip for Houston and Nashville.'),
  ('coeur-dalene', 5, 'Coeur d’Alene', 'House in town in Idaho, a short drive from the lake',
   'Spokane', 'About 45 minutes', '70s to 80s',
   '["Sandy beaches", "Swimming", "Silverwood theme park"]',
   '["Boat days", "Bike trails", "Small lake town"]',
   'Most of us would need a connecting flight.');

INSERT INTO listings (option_id, url, name, bedrooms, rating, price, price_from, price_to, checked_on) VALUES
  ('hill-country', 'https://www.airbnb.com/rooms/53881114', 'Historic ranch with a pool and farm animals', 5, '4.94 out of 5 (167 reviews)', 7277, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('hill-country', 'https://www.airbnb.com/rooms/53542240', 'Farmhouse with a pool, game room and guest house', 5, '4.97 out of 5 (115 reviews)', 6877, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('grand-lake', 'https://www.airbnb.com/rooms/980618857530565238', 'Log cabin with a hot tub, near Shadow Mountain Lake', 5, '4.92 out of 5 (39 reviews)', 8969, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('grand-lake', 'https://www.airbnb.com/rooms/50850295', 'Granby house with a hot tub and playroom', 6, '4.93 out of 5 (203 reviews)', 8255, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('lake-hartwell', 'https://www.airbnb.com/rooms/1673983772373190918', 'Lakefront house with a dock and hot tub', 7, '5.0 out of 5 (26 reviews)', 7435, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('lake-hartwell', 'https://www.airbnb.com/rooms/53722151', 'Lakefront house with a dock, kayaks and game room', 6, '4.88 out of 5 (40 reviews)', 6035, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('mt-hood', 'https://www.airbnb.com/rooms/995134424319069928', 'Big townhouse in Government Camp', 8, '4.65 out of 5 (20 reviews)', 8064, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('mt-hood', 'https://www.airbnb.com/rooms/1395273777398030946', 'Two creekside cabins with two hot tubs', 7, '5.0 out of 5 (17 reviews)', 9427, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('mt-hood', 'https://www.airbnb.com/rooms/774079862547073278', 'Lodge with an indoor pickleball court and hot tub', 5, '4.97 out of 5 (153 reviews)', 9853, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('coeur-dalene', 'https://www.airbnb.com/rooms/51578862', 'House with an arcade, movie room and fenced yard', 6, '4.87 out of 5 (224 reviews)', 7898, '2027-07-10', '2027-07-17', '2026-12-31'),
  ('coeur-dalene', 'https://www.vrbo.com/479535', 'Two cottages on one lot, walkable to downtown', 5, '8.8 out of 10 (70 reviews)', 7481, '2027-07-10', '2027-07-17', '2026-12-31');
