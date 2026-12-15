ALTER TABLE student
    ADD COLUMN IF NOT EXISTS grade VARCHAR(32);

UPDATE student
SET grade = (regexp_match(disambiguation_note, '^(小学[一二三四五六]年级|初[一二三]|高[一二三])'))[1]
WHERE grade IS NULL
  AND disambiguation_note ~ '^(小学[一二三四五六]年级|初[一二三]|高[一二三])';
