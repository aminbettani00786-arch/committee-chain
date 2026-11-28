// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {Committee} from "../src/Committee.sol";

contract DeployScript is Script {
    function run() external returns (Committee committee) {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");

        vm.startBroadcast(deployerPrivateKey);

        committee = new Committee();

        vm.stopBroadcast();

        console2.log("Committee deployed to:", address(committee));
    }
}
