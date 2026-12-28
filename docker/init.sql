\getenv password MEMORAIZE_PASSWORD
CREATE ROLE memoraize LOGIN PASSWORD :'password';
ALTER DATABASE memoraize OWNER TO memoraize;
