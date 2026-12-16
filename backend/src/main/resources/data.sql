ALTER TABLE zaposleni DROP CONSTRAINT IF EXISTS zaposleni_tip_zaposlenog_check;
ALTER TABLE zaposleni ADD CONSTRAINT zaposleni_tip_zaposlenog_check CHECK (tip_zaposlenog IN ('CISTAC', 'RECEPCIONER', 'MENADZER', 'MAJSTOR'));
