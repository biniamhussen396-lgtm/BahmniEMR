import socket
import logging
import configparser
import sys
from signal import signal, SIGPIPE, SIG_DFL, SIGINT
from threading import Event, Thread
import time
import datetime
import process_messages

class ConnectionManager:
    def __init__(self, machine_ip, machine_port):
        self.machine_ip = machine_ip
        self.machine_port = machine_port
        self.con_to_machine = None

    def __enter__(self):
        while True:
            self.con_to_machine = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            try:
                logging.info(f"Connecting to {self.machine_ip}:{self.machine_port}")
                self.con_to_machine.connect((self.machine_ip, self.machine_port))
                logging.info("Connection established successfully")
                return self.con_to_machine
            except OSError as e:
                logging.error(f"Error establishing connection: {e}")
            except Exception as ex:
                logging.error(f"Unexpected error in connection creation: {ex}")

            # Sleep before retrying the connection
            time.sleep(connection_retry_interval)

    def __exit__(self, exc_type, exc_value, traceback):
        try:
            if self.con_to_machine:
                # self.con_to_machine.close()
                logging.info("Connection established successfully")
        except Exception as ex:
            logging.error(f"Error closing connection: {ex}")

def setup_logging(logger_name, config):
    log_level = config.get("Logging", "log_level", fallback="INFO").upper()

    # Define log file path with fallback
    log_file_path = config.get("Logging", "log_file_path", fallback="../logs/mindray_BC_5000.log")

    # Configure logging to both console and file
    logging.basicConfig(
        level=log_level,
        format="%(asctime)s - %(levelname)s - %(message)s",
        handlers=[
            logging.StreamHandler(sys.stdout),
            logging.FileHandler(log_file_path)
        ]
    )

    return logging.getLogger(logger_name)


def load_config(config_file="../config/config.ini"):
    config = configparser.ConfigParser()
    config.read(config_file)
    return config

def signal_handler(sig, frame):
    logger.info(f"Received signal {sig}. Exiting gracefully.")
    sys.exit(0)

def clear_log_file(log_file_path, last_cleanup_time):
    current_time = datetime.datetime.now()
    time_since_cleanup = current_time - last_cleanup_time

    if time_since_cleanup.total_seconds() >= config.getint("Logging", "cleanup_interval_seconds", fallback=3600):
        try:
            with open(log_file_path, 'w'):
                pass
            logging.info(f"Log file {log_file_path} cleared at {current_time}")
            return current_time  # Update last_cleanup_time
        except Exception as ex:
            logging.error(f"Error clearing log file: {ex}")

    return last_cleanup_time  # No cleanup needed, return the unchanged timestamp

def run_log_cleanup_thread(log_file_path, cleanup_interval_seconds):
    last_cleanup_time = datetime.datetime.now()

    while True:
        time.sleep(cleanup_interval_seconds)
        last_cleanup_time = clear_log_file(log_file_path, last_cleanup_time)

def run_listener(machine_ip, machine_port, connection_retry_interval):
    exit_event = Event()
    buffer = ""

    while not exit_event.is_set():
        try:
            with ConnectionManager(machine_ip, machine_port) as con_to_machine:
                if con_to_machine is None:
                    logger.error("Connection could not be established. Retrying...")
                    time.sleep(connection_retry_interval)
                    continue  # Retry the connection

                # Connection successful, proceed with functionality
                while not exit_event.is_set():
                    try:
                        data = con_to_machine.recv(8096)
                        # if not data:
                        #     logger.info("Connection closed by the other side.")
                        #     break

                        buffer += data.decode("utf-8")
                        buffer = buffer.replace('\x0b', '')

                        messages = buffer.split('\r')  # Assuming messages are terminated by \r

                        # Process complete messages
                        if '\r' in buffer:
                            complete_messages = buffer.split('\r')
                            buffer = complete_messages[-1]  # Save any incomplete message for the next iteration
                            cleaned_messages = [message.strip('\x02') for message in complete_messages]
                            process_messages.process_hl7_messages(cleaned_messages[:-1])

                    except (OSError, KeyboardInterrupt) as e:
                        logger.exception(f"Error: {e}")
                    finally:
                        # Sleep before retrying the connection
                        exit_event.wait(connection_retry_interval)

        except (OSError, KeyboardInterrupt) as e:
            logger.exception(f"Error: {e}")
        finally:
            # Sleep before retrying the connection
            exit_event.wait(connection_retry_interval)

    logger.info("Exiting the script.")

if __name__ == "__main__":
    signal(SIGPIPE, SIG_DFL)
    signal(SIGINT, signal_handler)

    config_path = sys.argv[1] if len(sys.argv) > 1 else "../config/config.ini"
    config = load_config(config_path)
    logger = setup_logging(__name__, config)

    machine_ip = config.get("Connection", "machine_ip", fallback="192.168.10.9")
    machine_port = config.getint("Connection", "machine_port", fallback=5100)

    # Use fallback values from the config file
    connection_retry_interval = config.getint("Connection", "connection_retry_interval", fallback=5)

    # Start a separate thread to run the log cleanup function periodically
    log_cleanup_thread = Thread(target=run_log_cleanup_thread, args=(config.get("Logging", "log_file_path"), config.getint("Logging", "cleanup_interval_seconds", fallback=3600)))
    log_cleanup_thread.daemon = True
    log_cleanup_thread.start()

    try:
        run_listener(machine_ip, machine_port, connection_retry_interval)

        # Optionally add post-listening logic here
    except KeyboardInterrupt:
        logger.info("Script interrupted by user.")
