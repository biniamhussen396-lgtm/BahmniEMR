import socket

def send_hl7_message(host, port, hl7_message):
    try:
        # Create a socket object
        client_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        
        # Connect to the server
        client_socket.connect((host, port))
        
        # Send the HL7 message
        client_socket.sendall(hl7_message.encode('utf-8'))
        
        # Receive response from the server (optional)
        response = client_socket.recv(1024)
        print("Response from server:", response.decode('utf-8'))
        
    except Exception as e:
        print("An error occurred:", e)
    finally:
        # Close the socket
        client_socket.close()

if __name__ == "__main__":
    # Specify the host and port of the server
    server_host = '192.168.0.101'
    server_port = 9090
    
    # Example HL7 message
    hl7_message = """
MSH|^~\\&|DF5x|Dymind|||20231206163941||ORU^R01|20231205_200839_529|P|2.3.1||||||UNICODE\rPID|1\rPV1|1\rOBR|1||1461241|01001^Automated Count^99MRC||20231205200839|20231205200839|||||||20231205200839||||||||||HM||||||||admin\rOBX|1|IS|02001^Take Mode^99MRC||O||||||F\rOBX|2|IS|02002^Blood Mode^99MRC||W||||||F\rOBX|3|IS|02003^Test Mode^99MRC||CBC+DIFF||||||F\rOBX|4|NM|30525-0^Age^LN|||yr|||||F\rOBX|5|IS|09001^Remark^99MRC||||||||F\rOBX|6|IS|03001^Ref Group^99MRC||General||||||F\rOBX|7|NM|6690-2^WBC^LN||12.82|10*3/uL|3.50-9.50|H~A|||F\rOBX|8|NM|770-8^NEU%^LN||79.3|%|40.0-75.0|H~A|||F\rOBX|9|NM|736-9^LYM%^LN||13.0|%|20.0-50.0|L~A|||F\rOBX|10|NM|5905-5^MON%^LN||6.9|%|3.0-10.0|~N|||F\rOBX|11|NM|713-8^EOS%^LN||0.3|%|0.4-8.0|L~A|||F\rOBX|12|NM|706-2^BAS%^LN||0.5|%|0.0-1.0|~N|||F\rOBX|13|NM|751-8^NEU#^LN||10.17|10*3/uL|1.80-6.30|H~A|||F\rOBX|14|NM|731-0^LYM#^LN||1.67|10*3/uL|1.10-3.20|~N|||F\rOBX|15|NM|742-7^MON#^LN||0.88|10*3/uL|0.10-0.60|H~A|||F\rOBX|16|NM|711-2^EOS#^LN||0.04|10*3/uL|0.02-0.52|~N|||F\rOBX|17|NM|704-7^BAS#^LN||0.06|10*3/' bytes from ('192.168.70.43', 57293)
received b'uL|0.00-0.06|~N|||F\rOBX|18|NM|26477-0^*ALY#^LN||0.00|10*3/uL|0.00-0.20|~N|||F\rOBX|19|NM|13046-8^*ALY%^LN||0.0|%|0.0-2.0|~N|||F\rOBX|20|NM|11001^*LIC#^99MRC||0.37|10*3/uL|0.00-0.20|H~A|||F\rOBX|21|NM|11002^*LIC%^99MRC||2.9|%|0.0-2.5|H~A|||F\rOBX|22|NM|789-8^RBC^LN||4.84|10*6/uL|3.80-5.80|~N|||F\rOBX|23|NM|718-7^HGB^LN||13.4|g/dL|11.5-17.5|~N|||F\rOBX|24|NM|4544-3^HCT^LN||39.6|%|35.0-50.0|~N|||F\rOBX|25|NM|787-2^MCV^LN||81.8|fL|82.0-100.0|L~A|||F\rOBX|26|NM|785-6^MCH^LN||27.8|pg|27.0-34.0|~N|||F\rOBX|27|NM|786-4^MCHC^LN||33.9|g/dL|31.6-35.4|~N|||F\rOBX|28|NM|788-0^RDW-CV^LN||13.8|%|11.0-16.0|~N|||F\rOBX|29|NM|21000-5^RDW-SD^LN||41.9|fL|35.0-56.0|~N|||F\rOBX|30|NM|777-3^PLT^LN||307|10*3/uL|125-350|~N|||F\rOBX|31|NM|32623-1^MPV^LN||9.6|fL|6.5-12.0|~N|||F\rOBX|32|NM|32207-3^PDW^LN||14.9|fL|9.0-17.0|~N|||F\rOBX|33|NM|11003^PCT^99MRC||0.294|%|0.108-0.282|H~A|||F\rOBX|34|IS|34165-1^Imm Granulocytes?^LN||T||||||F\r\x1c\r'"""    
    # Send the HL7 message to the server
    send_hl7_message(server_host, server_port, hl7_message)
