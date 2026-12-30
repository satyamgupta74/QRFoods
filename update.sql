USE qr_food;
ALTER TABLE orders ADD pay_method ENUM('counter','upi'), ADD paid BOOLEAN DEFAULT FALSE;
