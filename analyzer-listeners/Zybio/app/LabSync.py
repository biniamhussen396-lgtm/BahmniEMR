import socket
import logging
import configparser
import os
import sys
import time 
import signal
from threading import Thread
import process_messages  # Import the module for processing messages

class Server:
    def __init__(self, host, port):
        self.host = host
        self.port = port
        self.server_socket = None

    def start(self):
        signal.signal(signal.SIGINT, self.signal_handler)

        self.server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)  # Set SO_REUSEADDR option

        while True:
            try:
                self.server_socket.bind((self.host, self.port))
                self.server_socket.listen(5)
                logging.info(f"Server listening on {self.host}:{self.port}")
                break  # Exit the loop if binding succeeds
            except OSError as e:
                logging.warning(f"Failed to bind: {e}. Attempting to release the port.")
                self.server_socket.close()
                # Wait for a brief moment to allow the socket to close
                time.sleep(1)
                logging.info("Attempting to bind again...")
                self.server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)  # Reinitialize the socket object

        try:
            while True:
                client_socket, client_address = self.server_socket.accept()
                logging.info(f"Connection established with {client_address}")
                client_thread = Thread(target=self.handle_client, args=(client_socket,))
                client_thread.start()
        except OSError as e:
            logging.error(f"Error accepting client connection: {e}")
        finally:
            self.server_socket.close()
            logging.info("Server socket closed.")


    def signal_handler(self, sig, frame):
        # Signal handler for KeyboardInterrupt
        logging.info("Received SIGINT, closing server socket and exiting.")
        if self.server_socket:
            self.server_socket.close()
        sys.exit(0)

    def handle_client(self, client_socket):
        buffer = ""
        try:
            while True:
                data = client_socket.recv(4096)
                if not data:
                    logging.info("Client disconnected")
                    break

                buffer += data.decode("utf-8")
                buffer = buffer.replace('\x0b', '')

                messages = buffer.split('\r')  # Assuming messages are terminated by \r

                if buffer:
                    complete_messages = buffer.split('\r')
                    buffer = complete_messages[-1]  # Save any incomplete message for the next iteration
                    cleaned_messages = [message.strip('\x02') for message in complete_messages]

                    try:
                        process_messages.process_hl7_messages(cleaned_messages[:-1])
                    except IndexError as ie:
                        logging.error(f"Index out of range error occurred: {ie}")
                        # Optionally handle the error gracefully, e.g., send an error response to the client
        except (socket.error, OSError) as e:
            logging.error(f"Socket error occurred: {e}")
        except Exception as e:
            logging.error(f"Error handling client: {e}")
        finally:
            client_socket.close()

def setup_logging(logger_name):
    log_file_path = "/srv/.qzpm/Zybio/logs/LabSync.log"
    os.makedirs(os.path.dirname(log_file_path), exist_ok=True)  # Ensure log directory exists

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s - %(levelname)s - %(message)s",
        handlers=[
            logging.StreamHandler(sys.stdout),
            logging.FileHandler(log_file_path)
        ]
    )
    return logging.getLogger(logger_name)

def load_config(config_file="/srv/.qzpm/Zybio/config/config.ini"):
    config = configparser.ConfigParser()
    config.read(config_file)
    return config

if __name__ == "__main__":
    config_path = sys.argv[1] if len(sys.argv) > 1 else "/srv/.qzpm/Zybio/config/config.ini"
    config = load_config(config_path)
    logger = setup_logging(__name__)

    server_host = config.get("Server", "host", fallback="localhost")
    server_port = config.getint("Server", "port", fallback=9090)

    server = Server(server_host, server_port)
    server.start()
