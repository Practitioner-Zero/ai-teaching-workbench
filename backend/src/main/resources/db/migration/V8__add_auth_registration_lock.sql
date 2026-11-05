CREATE TABLE app_auth_registration_lock (
    id SMALLINT PRIMARY KEY CHECK (id = 1)
);

INSERT INTO app_auth_registration_lock (id) VALUES (1);
