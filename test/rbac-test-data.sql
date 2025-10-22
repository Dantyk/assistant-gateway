-- RBAC test data for role resolution

-- Admin list
INSERT OR REPLACE INTO notes (key, value, updated_at) 
VALUES ('admins_list', '["lubo","admin","root"]', strftime('%s', 'now'));

-- Parent profile (mama)
INSERT OR REPLACE INTO notes (key, value, updated_at) 
VALUES ('profile.mama.is_parent', 'true', strftime('%s', 'now'));

-- Kid profile (danka)
INSERT OR REPLACE INTO notes (key, value, updated_at) 
VALUES ('profile.danka.is_kid', 'true', strftime('%s', 'now'));

-- Guest CIDR list
INSERT OR REPLACE INTO notes (key, value, updated_at) 
VALUES ('guest_cidr', '["192.168.1.0/24","10.0.0.0/8"]', strftime('%s', 'now'));
