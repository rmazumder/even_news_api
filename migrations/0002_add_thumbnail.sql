-- Add the Even G2 thumbnail column: base64 of raw 4-bit packed greyscale pixels
-- (144x144, 2 px/byte). Nullable — not every item carries an image.
ALTER TABLE news ADD COLUMN thumbnail TEXT;
