import socket

def run_server():
    buffer = ""
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    
    server_ip = "192.168.0.101"
    port = 9108

    server.bind((server_ip, port))
    server.listen(0)
    print(f"Listening on {server_ip}:{port}")

    # accept incoming connections
    client_socket, client_address = server.accept()
    print(f"Accepted connection from {client_address[0]}:{client_address[1]}")
    
    # receive data from the client
    while True:
        data = client_socket.recv(4096)

        buffer += data.decode("utf-8")
        buffer = buffer.replace('\x0b', '')

        messages = buffer.split('\r')  # Assuming messages are terminated by \r

        if '\r' in buffer:
            complete_messages = buffer.split('\r')
            buffer = complete_messages[-1]  # Save any incomplete message for the next iteration
            cleaned_messages = [message.strip('\x02') for message in complete_messages]

        print(f"Received: {cleaned_messages}")


run_server()
