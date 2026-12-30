CREATE DATABASE IF NOT EXISTS qr_food;
USE qr_food;
CREATE TABLE menu_items(id INT AUTO_INCREMENT PRIMARY KEY, category VARCHAR(50), name VARCHAR(100), price DECIMAL(8,2), available BOOLEAN DEFAULT TRUE);
CREATE TABLE sessions(id INT AUTO_INCREMENT PRIMARY KEY, token CHAR(36) UNIQUE, table_no INT, phone VARCHAR(15), closed BOOLEAN DEFAULT FALSE);
CREATE TABLE orders(id INT AUTO_INCREMENT PRIMARY KEY, session_id INT, note VARCHAR(255), status ENUM('Received','Preparing','Ready','Served') DEFAULT 'Received', pay_method ENUM('counter','upi'), paid BOOLEAN DEFAULT FALSE, pg_id VARCHAR(63), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(session_id) REFERENCES sessions(id));
CREATE TABLE order_items(order_id INT, name VARCHAR(100), price DECIMAL(8,2), qty INT, FOREIGN KEY(order_id) REFERENCES orders(id));
CREATE TABLE requests(id INT AUTO_INCREMENT PRIMARY KEY, session_id INT, type ENUM('waiter','bill'), done BOOLEAN DEFAULT FALSE, FOREIGN KEY(session_id) REFERENCES sessions(id));
INSERT INTO menu_items(category,name,price) VALUES
('Starters','Paneer Tikka',220),('Starters','Veg Spring Roll',160),('Main Course','Paneer Butter Masala',260),('Main Course','Dal Tadka',180),('Main Course','Chicken Biryani',280),('Breads','Butter Naan',50),('Breads','Tandoori Roti',25),('Drinks','Masala Chaas',60),('Drinks','Fresh Lime Soda',80),('Desserts','Gulab Jamun',90);
