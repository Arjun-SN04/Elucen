-- Runs once when the postgres volume is first created.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE DATABASE elucen_test OWNER elucen;
\connect elucen_test
CREATE EXTENSION IF NOT EXISTS vector;
